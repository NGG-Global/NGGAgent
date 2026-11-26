# NGG brand assets

## Logo

| File                                         | What it is                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `ngg-logo-source.png`                        | The file supplied by the product owner on 2026-11-26, byte for byte. 1235×1274 PNG with alpha.  |
| `../src/assets/brand/ngg-logo.png`           | UI copy, 109×128 (covers display up to 40 px tall at 3×). Bundled and hashed by Vite.           |
| `../public/favicon-32.png`, `favicon-48.png` | Browser icons: the logo on a rounded deep-plum (#241C35) tile.                                  |
| `../public/apple-touch-icon.png`             | 180×180 home-screen icon: the logo on a full-bleed deep-plum square (iOS applies its own mask). |

### Processing applied to the derived files

Only technical preparation; the drawing, proportions and colours are unchanged.

1. Pixels with alpha below 24 (of 255) set to fully transparent. The source carries a faint haze of near-invisible pixels around the shapes, left by background removal; it shows as speckles on dark backgrounds.
2. Cropped to the visible artwork plus 8 px.
3. Downscaled with Lanczos on premultiplied alpha (Pillow `RGBa`), so edges do not pick up dark fringes.

### Usage rules

- Use the file as supplied. Never redraw, trace, recolour, stretch or add effects.
- The triangle is light grey and the letters mid grey, so the logo needs a dark ground: directly on the plum navigation rail, and on a plum tile on white or light surfaces (`Wordmark` in `src/app/Wordmark.tsx` does both).
- Minimum size: 28 px tall. Below that the letters "NGG" are no longer legible.

### Still needed from NGG

A vector master (SVG or PDF), a version approved for light backgrounds, the brand guideline for clear space and minimum size, and confirmation of whether the triangle may be used without the letters (for very small icons). See `docs/MANUAL_ACTIONS.md`, item B2.
