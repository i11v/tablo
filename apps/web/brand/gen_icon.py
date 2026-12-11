"""Render the tablo 't.' app icon in the current design language.

The mark is the wordmark reduced to its initial: a Doto `t` set as the
board's dot-matrix LED numerals (square dots with a visible grid gap, like
`Countdown` on iOS, one step heavier so it holds at home-screen size) and the
square full stop that is the live-connection signal, glowing in
`make` green. It sits on the same ground as the app, in each appearance:

- dark   — the LED board: `--ground` radial (#101014 -> #08080a), bone ink.
- light  — warm paper, as the iOS light theme: #fbfaf6 -> #f2f0ea, near-black
           ink, the deepened paper green, only a faint tint of glow.
- tinted — grayscale for iOS's tinted home screen: the system tints by
           luminance, so the stop is kept brightest.

Masters are FULL-BLEED (no rounded corners) — iOS / PWA apply their own mask.
Writes the iOS AppIcon set (light = any, dark, tinted) and the PWA source
(`public/icon.png`, dark: the web app is dark-only)."""
import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
APPS = os.path.normpath(os.path.join(HERE, "..", ".."))
# the same variable Doto the iOS app ships (see README.md for the source URL)
FONT = os.path.join(APPS, "ios", "Tablo", "Resources", "Fonts", "Doto-Variable.ttf")
DOTO_WEIGHT = 800  # Countdown uses 700; 800 keeps the dots legible at 60pt
DOTO_ROUND = 0     # square dots, the font default the app renders with

SIZE = 1024

# token values from apps/ios/Tablo/Theme/Palette.swift (dark, light)
APPEARANCES = {
    "dark": dict(
        ground_top=0x101014, ground=0x08080A,  # groundGlow -> bg
        ink=0xECEAE3, make=0x22E06B, glow=0.47,
    ),
    "light": dict(
        ground_top=0xFBFAF6, ground=0xF2F0EA,
        ink=0x19181B, make=0x0D8442, glow=0.12,
    ),
    "tinted": dict(
        ground_top=0x141414, ground=0x000000,
        ink=0xB4B4B4, make=0xFFFFFF, glow=0.47,
    ),
}


def rgb(hex_):
    return ((hex_ >> 16) & 0xFF, (hex_ >> 8) & 0xFF, hex_ & 0xFF)


def ground(size, top, bottom):
    # --ground: radial-gradient(120% 80% at 50% 0%, top, bottom 72%)
    y, x = np.mgrid[0:size, 0:size].astype(np.float64)
    d = np.sqrt(((x - size / 2.0) / (1.2 * size)) ** 2 + (y / (0.8 * size)) ** 2)
    t = np.clip(d / 0.72, 0.0, 1.0)[..., None]
    a, b = np.array(rgb(top), float), np.array(rgb(bottom), float)
    px = (a * (1 - t) + b * t).round().astype(np.uint8)
    alpha = np.full((size, size, 1), 255, np.uint8)
    return Image.fromarray(np.concatenate([px, alpha], axis=2), "RGBA")


def render(look, size=SIZE):
    c = APPEARANCES[look]
    img = ground(size, c["ground_top"], c["ground"])
    font = ImageFont.truetype(FONT, round(size * 0.7))  # glyph 0.7x the canvas
    font.set_variation_by_axes([DOTO_ROUND, DOTO_WEIGHT])
    fs = font.size
    sq = round(fs * 0.16)  # the wordmark's full stop: a 0.16em square
    draw = ImageDraw.Draw(img)
    # position off the INK box of the "t": the monospace advance carries a
    # wide trailing sidebearing, so "t." would read loose
    x0, y0, x1, y1 = draw.textbbox((0, 0), "t", font=font, anchor="ls")
    gap = round(sq * 0.6)
    block_w = (x1 - x0) + gap + sq
    pen = (size - block_w) / 2.0 - x0
    baseline = (size - (y0 + y1)) / 2.0 - round(size * 0.035)  # optical nudge up
    sx, sy = pen + x1 + gap, baseline - sq
    make = rgb(c["make"])

    # the stop's static glow (never a pulse) — the status-dot halo
    halo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(halo).rectangle(
        [sx, sy, sx + sq, sy + sq], fill=make + (round(255 * c["glow"]),)
    )
    halo = halo.filter(ImageFilter.GaussianBlur(sq * 0.55))
    img = Image.alpha_composite(img, halo)

    draw = ImageDraw.Draw(img)
    draw.text((pen, baseline), "t", font=font, fill=rgb(c["ink"]) + (255,), anchor="ls")
    draw.rectangle([sx, sy, sx + sq, sy + sq], fill=make + (255,))
    img = img.convert("RGB")  # iOS wants opaque icons
    return img.convert("L").convert("RGB") if look == "tinted" else img


def main():
    icons = {look: render(look) for look in APPEARANCES}

    # iOS: one 1024 master per appearance; Xcode derives every size
    appiconset = os.path.join(
        APPS, "ios", "Tablo", "Resources", "Assets.xcassets", "AppIcon.appiconset"
    )
    files = {"light": "icon-1024.png", "dark": "icon-1024-dark.png", "tinted": "icon-1024-tinted.png"}
    images = []
    for look, name in files.items():
        icons[look].save(os.path.join(appiconset, name), optimize=True)
        entry = {"filename": name, "idiom": "universal", "platform": "ios", "size": "1024x1024"}
        if look != "light":
            entry["appearances"] = [{"appearance": "luminosity", "value": look}]
        images.append(entry)
    with open(os.path.join(appiconset, "Contents.json"), "w") as f:
        json.dump({"images": images, "info": {"author": "xcode", "version": 1}}, f, indent=2)
        f.write("\n")

    # web: the dark board master; public/icon.png is the vite-plugin-pwa source
    icons["dark"].save(os.path.join(HERE, "icon-1024.png"), optimize=True)
    public = os.path.normpath(os.path.join(HERE, "..", "public"))
    icons["dark"].save(os.path.join(public, "icon.png"), optimize=True)
    print("written iOS AppIcon (light/dark/tinted), brand/icon-1024.png, public/icon.png")


if __name__ == "__main__":
    main()
