# Mimo pet art (prototype)

`spritesheet.webp` is **not original art**. It is the default pet spritesheet
from the OpenPets project, bundled here as prototype art while the real Mimo
sprite is drawn. It is expected to be replaced.

## Provenance

- Source repo: `OpenPetsHQ/openpets`
- File: `apps/desktop/assets/default-pet-spritesheet.webp`
- Revision: `4b1e0715938fe373fb2df528ef07aed9e27a4c79` (fetch by commit, never by
  `main`: a binary is committed into this repo, so a later rebuild must not
  silently pick up different art)
- License: MIT — see `LICENSE-openpets.txt`, reproduced from the same revision.
  Copyright (c) 2026 OpenPets.
- SHA-256 of the committed bytes:
  `c629f34bb7496f52757898e398f47623cdf57d65ddecce062cb03663806bb536`
- Dimensions: 1536 × 2288 — 8 columns × 192 px, 11 rows × 208 px (the v2 grid,
  which is the one that can gaze).

Anyone later confirming the committed binary is the bytes that revision served
should check the checksum above, not just that the URL still resolves.

## Usage

Prototype art only. Do not ship it as Mimo's final art. The plan collects the
art decision; this file exists so the substitution point is obvious.

## `music-player-buddy/` must not ship

`music-player-buddy/` in the repo root is a catalog pet downloaded from
`openpets.dev`. It **must never be committed or shipped**. It is unrelated to
this asset:

- it is a 1536 × 1872 **v1** sheet — 9 rows, no gaze row;
- its `pet.json` is OpenPets' **catalog** manifest (`id`, `displayName`,
  `description`, `spritesheetPath`, `category`, `subcategory`), a completely
  different shape from the sheet-geometry manifest this directory uses.

Nothing here should be copied from, diffed against, or reconciled with it.
