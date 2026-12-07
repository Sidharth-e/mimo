#!/usr/bin/env python3
"""Pack the PixelLab frames in scripts/pet/frames/ into Mimo's spritesheet and manifest.

    python3 scripts/pet/build_sheet.py

Each animation is one folder of numbered 96x96 PNGs (0.png is PixelLab's input frame, the
rest are generated). ANIMATIONS below picks which frames play, in order, and how. Every frame is
upscaled 2x with nearest-neighbour to a 192x192 cell, so at the app's PET_SCALE of 0.5 the pet
draws one art pixel per CSS pixel (and one per device pixel squared on a Retina screen).

All art faces left; the app mirrors it to face right. Needs Pillow.
"""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FRAMES = Path(__file__).resolve().parent / "frames"
OUT = ROOT / "src" / "assets" / "pets" / "mimo"

SCALE = 2
CELL = 96 * SCALE
COLUMNS = 8

# name -> (source folder, frame indices, loopMs, iterations or None for an infinite loop)
ANIMATIONS = {
    "idle": ("idle", [0, 1, 2, 3, 4], 1250, None),
    "runLeft": ("fly", [0, 1, 2, 3, 4, 5, 6], 840, None),
    "greet": ("greet", [0, 1, 2, 3, 4, 5, 6], 1050, 1),
    # Rests on its last frame, the flared pose.
    "alert": ("alert", [0, 1, 2, 3, 4], 750, 1),
    # Rests on its last frame, the deepest droop: the hot-machine slump holds it.
    "slump": ("slump", [0, 1, 2, 3, 4], 1220, 1),
    "waiting": ("waiting", [0, 1, 2, 3, 4], 1300, None),
    # Typing on a laptop: the base frame with a laptop added (edit_image_pixen), then animated.
    # Frame 6 repeats frame 0, so the loop stops at 5. (frames/working/ is the older,
    # laptop-less version, kept in case you want it back.)
    "working": ("laptop", [0, 1, 2, 3, 4, 5], 900, None),
    "thinking": ("thinking", [0, 1, 2, 3, 4], 1500, None),
    "celebrate": ("celebrate", [0, 1, 2, 3, 4, 5, 6], 1100, 1),
    # Frames 0-1 are still falling asleep; the loop is the eyes-closed breathing.
    "sleep": ("sleep", [2, 3, 4, 5], 2400, None),
    # Generated from sleep/5.png pinned to end on the base frame; must fit inside WAKE_HOLD_MS.
    "wake": ("wake", [0, 1, 2, 3, 4, 5, 6], 1400, 1),
    # Click reactions (Pet.tsx): one pat, or three quick clicks.
    "petted": ("petted", [0, 1, 2, 3, 4, 5, 6], 1200, 1),
    "tickled": ("tickled", [0, 1, 2, 3, 4, 5, 6], 1100, 1),
    # Random play at rest, each repeated so a play lasts ~3-4s rather than a blink. playLoop's
    # duration and iterations must match `.pet-spin` in globals.css, which turns the whole sprite
    # a full circle over each tumble; playLoop and playTail were generated
    # pinned to end on the base frame, so their last frame repeats the first and is dropped.
    "playLoop": ("playLoop", [0, 1, 2, 3, 4, 5], 1400, 2),
    "playSwat": ("playSwat", [0, 1, 2, 3, 4, 5, 6], 1500, 2),
    "playTail": ("playTail", [0, 1, 2, 3, 4, 5], 1600, 2),
    # Bopping a ball: base frame + ball (edit_image_pixen), animated pinned back to it. Three
    # bounces per play, so it reads as a game rather than a twitch.
    "playBall": ("playBall", [0, 1, 2, 3, 4, 5], 1100, 3),
}


def main() -> None:
    rows = len(ANIMATIONS)
    sheet = Image.new("RGBA", (COLUMNS * CELL, rows * CELL), (0, 0, 0, 0))
    manifest_animations = {}

    for row, (name, (folder, indices, loop_ms, iterations)) in enumerate(ANIMATIONS.items()):
        if len(indices) > COLUMNS:
            raise SystemExit(f"{name}: {len(indices)} frames do not fit one {COLUMNS}-column row")
        for column, index in enumerate(indices):
            frame = Image.open(FRAMES / folder / f"{index}.png").convert("RGBA")
            if frame.size != (96, 96):
                raise SystemExit(f"{folder}/{index}.png is {frame.size}, expected 96x96")
            frame = frame.resize((CELL, CELL), Image.NEAREST)
            sheet.alpha_composite(frame, (column * CELL, row * CELL))
        entry = {"row": row, "frames": len(indices), "loopMs": loop_ms}
        if iterations is not None:
            entry["iterations"] = iterations
        manifest_animations[name] = entry

    sheet.save(OUT / "spritesheet.webp", "WEBP", lossless=True, quality=100, method=6)

    manifest = {
        "id": "mimo-pet",
        "displayName": "Mimo",
        "spritesheet": "spritesheet.webp",
        "frameWidth": CELL,
        "frameHeight": CELL,
        "columns": COLUMNS,
        "rows": rows,
        "animations": manifest_animations,
    }
    lines = ",\n".join(
        f'    "{name}": {json.dumps(entry, separators=(", ", ": "))}'
        for name, entry in manifest_animations.items()
    )
    header = json.dumps({k: v for k, v in manifest.items() if k != "animations"}, indent=2)
    text = header[:-2] + ',\n  "animations": {\n' + lines + "\n  }\n}\n"
    json.loads(text)  # the hand-formatted manifest must still parse
    (OUT / "pet.json").write_text(text)
    print(f"wrote {sheet.size[0]}x{sheet.size[1]} sheet, {rows} animations")


if __name__ == "__main__":
    main()
