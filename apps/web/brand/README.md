# tablo brand assets — the `t.` app icon

The product icon is the wordmark reduced to its initial: a Doto **`t`** + the
green **full-stop square** that doubles as the live-connection signal, on the
app's own ground. The `t` is set like the board's LED countdowns: square dots
with a visible grid gap (Doto weight 800, one step heavier than the
countdowns' 700 so it holds at home-screen size), `0.7×` the canvas. The full
stop is the wordmark's `0.16em` square with a static `make` glow, and the
block gets the `-0.035×` optical nudge up.

One icon per iOS appearance, all from the `Palette` tokens:

| appearance | ground | `t` | stop |
| --- | --- | --- | --- |
| light (any) | warm paper `#fbfaf6 → #f2f0ea` | `#19181b` | `#0d8442`, faint glow |
| dark | the LED board `#101014 → #08080a` | `#eceae3` | `#22e06b`, LED glow |
| tinted | grayscale on black | mid grey | white (brightest, so it carries the tint) |

The web app is dark-only, so the PWA uses the dark icon.

Masters are **full-bleed** (no rounded corners) — iOS / Android / PWA apply
their own corner mask, so we never bake one in.

## Files

- `gen_icon.py` — the generator (the source of truth for the raster assets).
  It renders from the variable Doto the iOS app ships
  (`apps/ios/Tablo/Resources/Fonts/Doto-Variable.ttf`, from Google Fonts), so
  the icon and the in-app numerals share one font file.
- `icon-1024.png` — the full-bleed 1024² dark master (reference).

## Regenerate

```bash
uv run --with pillow --with numpy python apps/web/brand/gen_icon.py
```

Writes:

- the iOS AppIcon set: `apps/ios/Tablo/Resources/Assets.xcassets/AppIcon.appiconset/`
  (`icon-1024.png` light/any, `icon-1024-dark.png`, `icon-1024-tinted.png`, and
  its `Contents.json`). Xcode derives every size from the 1024 masters.
- `icon-1024.png` here and the **PWA generator source** `../public/icon.png`.
  The favicon / apple-touch / maskable / manifest icon set is produced from
  `public/icon.png` at build time by `vite-plugin-pwa` +
  `@vite-pwa/assets-generator` (see `pwa-assets.config.ts`), which also injects
  the `<link>` tags — so there are no hand-maintained favicon files or links.
