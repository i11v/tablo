# tablo brand assets — the `t.` app icon

The product icon is the wordmark reduced to its initial: a dot-matrix **`t`**
(Doto's lowercase t on its 5×7 grid) + the green **full-stop square** that
doubles as the live-connection signal, on the warm near-black board.

On iOS it is a layered **Liquid Glass** icon (Icon Composer `.icon`, iOS 26+):

| layer | what | glass |
| --- | --- | --- |
| fill | the board, `#1b1b20 → #08080a` (dark: `#101014 → #08080a`) | — |
| `t` group | 12 dots, 54 pt on a 68 pt pitch, 6 pt corners, `#eceae3` | specular, neutral shadow, 0.15 translucency |
| `Stop` group | 112 pt square (the wordmark's 0.16em stop), `#22e06b` | specular, neutral shadow, no glow |

iOS derives the dark, clear and tinted looks from the layers, and Xcode renders
flat fallbacks for iOS 18–25. The web app can't use `.icon`, so the PWA gets a
flat render of the same geometry.

## Files

- `gen_icon.py` — the generator (the source of truth for the icon).
- `icon-1024.png` — the flat 1024² render (reference, same as the PWA source).

## Regenerate

```bash
uv run --with pillow --with numpy python apps/web/brand/gen_icon.py
```

Writes:

- `apps/ios/Tablo/Resources/AppIcon.icon/` — `icon.json` and the two SVG layers
  under `Assets/`. Open it in Icon Composer (Xcode › Open Developer Tool) to
  preview or tweak the glass. To render it from the command line on a Mac:
  `ictool AppIcon.icon --export-image --output-file out.png --platform iOS
  --rendition Default --width 1024 --height 1024 --scale 1` (renditions:
  Default, Dark, TintedLight, TintedDark, ClearLight, ClearDark; `ictool` is in
  `Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/`).
- `icon-1024.png` here and the **PWA generator source** `../public/icon.png`.
  The favicon / apple-touch / maskable / manifest icon set is produced from
  `public/icon.png` at build time by `vite-plugin-pwa` +
  `@vite-pwa/assets-generator` (see `pwa-assets.config.ts`), which also injects
  the `<link>` tags — so there are no hand-maintained favicon files or links.
