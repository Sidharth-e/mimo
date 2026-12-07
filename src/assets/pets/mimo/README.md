# Mimo pet art

Mimo is a small flying sea-spirit creature, generated as pixel art with
[PixelLab](https://pixellab.ai) (Pro image model, then `animate_image` per pose).

- Base sprite: PixelLab gallery asset `1796651134402`, variation 0 (96 × 96).
- Every animation was generated from that one frame, so the character stays
  consistent. Source frames: `scripts/pet/frames/<animation>/<n>.png`
  (`0.png` is the base frame itself).
- `spritesheet.webp` and `pet.json` are **generated**. Do not edit them by hand:
  change `ANIMATIONS` in `scripts/pet/build_sheet.py` and run
  `python3 scripts/pet/build_sheet.py` (needs Pillow).

## Sheet layout

- 8 columns × 17 rows of 192 × 192 cells (1536 × 3264). Each 96 px source frame
  is upscaled 2× with nearest-neighbour, so at `PET_SCALE` 0.75 the pet draws each
  art pixel as 3 device pixels on Retina; `image-rendering: pixelated` keeps it crisp.
- **Every row faces left.** The app mirrors the sprite to face right; a row drawn
  facing right would make the pet moonwalk (see `resolveSprite` in
  `src/features/pet/state.ts`).
- The glow around the pet is a CSS `drop-shadow`, not part of the art.

## Before a public release

The base sprite was generated with a third-party painting uploaded as a
reference image in PixelLab. Before shipping publicly, make sure Mimo is
distinct enough from that reference, and check PixelLab's terms for commercial
use of generated assets.

## `music-player-buddy/` must not ship

`music-player-buddy/` in the repo root, if present, is a catalog pet downloaded
from `openpets.dev`. It **must never be committed or shipped**, and nothing here
derives from it.
