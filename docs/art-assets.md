# ATLAS Games: art to create

Art for the games site's new home page. All paths are inside `apps/games/public/`.

## Style for every piece

- Painted, storybook illustration in the style of the home page mock: coastline, map and field-journal feel.
- Warm light, soft texture, clear shapes that still read when small.
- Palette: parchment `#F8F0E3`, navy `#101F3A`, coral `#BF402B`, sage `#8EAD8B`, gold `#F4C95D`.
- No text in the pictures, except the pack wrapper.
- Export each piece on its own at full size. Do not crop them out of the mock.

## 1. Pack 1 wrapper (most important)

- [x] `art/pack-1.webp`, **1000 × 1400**, WebP with a **transparent background**
- A blue foil booster wrapper with crimped top and bottom edges.
- Text: "ATLAS GAMES" and "PACK 1", with the logo above.
- Picture: a lighthouse and red-roofed house on a rocky coast, pines, sea and clouds.
- Straight upright and filling the frame. No tilt, drop shadow or backing colour: the page adds tilt and shadow.

## 2. Game cards

Each is **1200 × 800** (3:2) JPG.

| Done | File | Game | Picture |
|---|---|---|---|
| [x] | `art/games/putty.jpg` | Putty | A golf ball in grass, a tree, a red flag, sea and hills behind |
| [x] | `art/games/doodle.jpg` | Doodle | A spiral sketchbook with a pencil drawing of a lighthouse, a pencil beside it, on wood |
| [x] | `art/games/black-swan.jpg` | Outlier | A fanned stack of pink, blue and lilac cards with a large "?" on top, on wood |
| [x] | `art/games/risk-pool.jpg` | Risk Pool | Pool balls (8, 9, red, cream) on green felt |
| [x] | `art/games/wordweb.jpg` | Word Web | An angled crossword grid with a few blue squares |

Framing, so nothing important gets cut or covered:

- Put the main subject in the **middle half** of the width. Phones crop the sides to a narrow strip.
- Keep the **top quarter** plain. The "Completed" and "Next up" labels sit there.

## 3. Hero painting

- [x] `art/hero-map.webp`, about 3:1 (2880 × 960 is ideal)
- Coastline scene that fades to plain parchment on the left, where the title and button sit.
- Keep the key details in the middle band. The top and bottom are cropped on wide screens.

## 4. Logo (optional)

- [ ] A compass-style "A" as in the mock, square, **512 × 512** or SVG, transparent background
- It would replace `brand/helm-logo.png` (shown at 40 px, kept at 160) and `brand/icon.png` (the browser tab icon, 64 px), so it must read at 32 px.

## 5. Archive Pack (later)

These show plain icons today. Each new file also needs one line in `apps/games/src/lib/siteArt.ts`.

- [ ] `art/pack-archive.png`, same spec as the Pack 1 wrapper
- [ ] `art/games/box-plot.jpg`, 1200 × 800
- [ ] `art/games/cube-rush.jpg`, 1200 × 800
- [ ] `art/games/assumption-drift.jpg`, 1200 × 800
