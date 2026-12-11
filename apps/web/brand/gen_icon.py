"""Generate the tablo 't.' app icon.

The mark is the wordmark reduced to its initial: a dot-matrix `t` (the
board's LED face, Doto, drawn on its 5x7 grid) and the square full stop that
is the live-connection signal, in `make` green, on the warm near-black board.

iOS uses Apple's layered icon format (Icon Composer `.icon`, iOS 26+ Liquid
Glass): this writes `apps/ios/Tablo/Resources/AppIcon.icon/` — the board as
the icon fill, and the `t` and the stop as two glass layers in their own
groups, so the system gives them depth, specular edges and a shadow, and
derives the dark, clear and tinted looks. Xcode also renders flat fallbacks
from it for iOS 18-25.

The PWA can't use `.icon`, so this also writes a flat render of the same
geometry to `public/icon.png` (the vite-plugin-pwa source) and `icon-1024.png`.
Open `AppIcon.icon` in Icon Composer to preview or tweak the glass."""
import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
APPS = os.path.normpath(os.path.join(HERE, "..", ".."))
ICON = os.path.join(APPS, "ios", "Tablo", "Resources", "AppIcon.icon")

SIZE = 1024  # Icon Composer's iOS canvas, in points

# Doto's lowercase t on its dot grid (row, column)
T_DOTS = [(0, 1), (1, 1), (2, 0), (2, 1), (2, 2), (2, 3), (3, 1), (4, 1), (5, 1), (5, 4), (6, 2), (6, 3)]
PITCH = 68  # grid pitch
DOT = 54    # dot size: the gap between dots is what reads as LED
RADIUS = 6  # a hint of rounding so the glass edge catches light
STOP = 112  # the wordmark's full stop: a 0.16em square
GAP = 64    # between the t's ink and the stop

# Palette.swift tokens
INK = 0xECEAE3
MAKE = 0x22E06B
BOARD_TOP, BOARD = 0x1B1B20, 0x08080A
BOARD_DARK_TOP = 0x101014


def rgb(h):
    return ((h >> 16) & 0xFF, (h >> 8) & 0xFF, h & 0xFF)


def hexs(h):
    return "#%06x" % h


def color(h):
    r, g, b = (c / 255 for c in rgb(h))
    return f"extended-srgb:{r:.5f},{g:.5f},{b:.5f},1.00000"


def geometry():
    t_w = 5 * PITCH - (PITCH - DOT)
    t_h = 7 * PITCH - (PITCH - DOT)
    x0 = (SIZE - (t_w + GAP + STOP)) / 2
    y0 = (SIZE - t_h) / 2 - round(SIZE * 0.035)  # optical nudge up
    dots = [(x0 + c * PITCH, y0 + r * PITCH, DOT) for r, c in T_DOTS]
    stop = (x0 + t_w + GAP, y0 + t_h - STOP, STOP)  # sits on the baseline
    return dots, stop


def svg(squares, fill):
    rects = "".join(
        f'<rect x="{x:g}" y="{y:g}" width="{s}" height="{s}" rx="{RADIUS}"/>' for x, y, s in squares
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" '
        f'viewBox="0 0 {SIZE} {SIZE}"><g fill="{fill}">{rects}</g></svg>\n'
    )


def layer(name, image, fill):
    return {
        "name": name,
        "image-name": image,
        "glass": True,
        "fill-specializations": [
            {"value": {"solid": color(fill)}},
            {"appearance": "tinted", "value": {"solid": "extended-gray:1.00000,1.00000"}},
        ],
    }


def group(name, lyr, shadow, translucency):
    return {
        "name": name,
        "layers": [lyr],
        "lighting": "individual",
        "specular": True,
        "shadow": shadow,
        "translucency": {"enabled": translucency > 0, "value": translucency},
    }


def write_icon(dots, stop):
    assets = os.path.join(ICON, "Assets")
    os.makedirs(assets, exist_ok=True)
    with open(os.path.join(assets, "t.svg"), "w") as f:
        f.write(svg(dots, hexs(INK)))
    with open(os.path.join(assets, "stop.svg"), "w") as f:
        f.write(svg([stop], hexs(MAKE)))

    def board(top):
        return {
            "linear-gradient": [color(top), color(BOARD)],
            "orientation": {"start": {"x": 0.5, "y": 0}, "stop": {"x": 0.5, "y": 0.75}},
        }

    doc = {
        "fill-specializations": [
            {"value": board(BOARD_TOP)},
            {"appearance": "dark", "value": board(BOARD_DARK_TOP)},
        ],
        "groups": [
            # front: the live signal; a green-tinted shadow stands in for its LED glow
            group("Stop", layer("Stop", "stop.svg", MAKE), {"kind": "layer-color", "opacity": 0.6}, 0),
            group("t", layer("t", "t.svg", INK), {"kind": "neutral", "opacity": 0.5}, 0.15),
        ],
        "supported-platforms": {"squares": ["iOS"]},
    }
    with open(os.path.join(ICON, "icon.json"), "w") as f:
        json.dump(doc, f, indent=2)
        f.write("\n")


def flat(dots, stop):
    # board: vertical gradient, as the icon fill
    t = np.clip(np.linspace(0, 1, SIZE) / 0.75, 0, 1)[:, None, None]
    a, b = np.array(rgb(BOARD_TOP), float), np.array(rgb(BOARD), float)
    px = np.broadcast_to(a * (1 - t) + b * t, (SIZE, SIZE, 3)).round().astype(np.uint8)
    img = Image.fromarray(np.ascontiguousarray(px), "RGB").convert("RGBA")
    x, y, s = stop
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).rectangle([x, y, x + s, y + s], fill=rgb(MAKE) + (120,))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(s * 0.5)))
    d = ImageDraw.Draw(img)
    for dx, dy, ds in dots:
        d.rounded_rectangle([dx, dy, dx + ds, dy + ds], RADIUS, fill=rgb(INK))
    d.rounded_rectangle([x, y, x + s, y + s], RADIUS, fill=rgb(MAKE))
    return img.convert("RGB")


def main():
    dots, stop = geometry()
    write_icon(dots, stop)
    img = flat(dots, stop)
    img.save(os.path.join(HERE, "icon-1024.png"), optimize=True)
    img.save(os.path.join(HERE, "..", "public", "icon.png"), optimize=True)
    print("written ios AppIcon.icon, brand/icon-1024.png, public/icon.png")


if __name__ == "__main__":
    main()
