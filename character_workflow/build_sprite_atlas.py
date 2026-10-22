#!/usr/bin/env python3
"""Assemble horizontal 8-frame action strips into a transparent sprite atlas.
Requires: pip install pillow

Example:
python build_sprite_atlas.py --input-dir strips --output-dir output
Expected files: strips/idle.png, strips/walk.png, strips/run.png, etc.
Each strip must contain exactly 8 frames arranged left-to-right.
"""
import argparse, json
from pathlib import Path
from PIL import Image

DEFAULT_ACTIONS = [
    "idle", "walk", "run", "wave", "drowsy", "flip", "think",
    "typing", "hands_up", "fly", "peek", "blink", "talk", "celebrate"
]

def split_strip(path, count):
    strip = Image.open(path).convert("RGBA")
    frames = []
    for i in range(count):
        x0 = round(i * strip.width / count)
        x1 = round((i + 1) * strip.width / count)
        frames.append(strip.crop((x0, 0, x1, strip.height)))
    return frames

def fit_frame(frame, width, height):
    frame = frame.convert("RGBA")
    # Trim transparent outer padding, if present.
    bbox = frame.getchannel("A").getbbox()
    if bbox:
        frame = frame.crop(bbox)
    if frame.width == 0 or frame.height == 0:
        return Image.new("RGBA", (width, height), (0, 0, 0, 0))
    scale = min(width / frame.width, height / frame.height)
    size = (max(1, round(frame.width * scale)), max(1, round(frame.height * scale)))
    frame = frame.resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    # Center horizontally and bottom-align for a stable standing baseline.
    canvas.alpha_composite(frame, ((width - frame.width) // 2, height - frame.height))
    return canvas

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input-dir", type=Path, required=True)
    p.add_argument("--output-dir", type=Path, default=Path("sprite_output"))
    p.add_argument("--actions", default=",".join(DEFAULT_ACTIONS),
                   help="Comma-separated row order; each file must be <action>.png")
    p.add_argument("--frame-width", type=int, default=192)
    p.add_argument("--frame-height", type=int, default=208)
    p.add_argument("--frames-per-action", type=int, default=8)
    p.add_argument("--allow-missing", action="store_true")
    args = p.parse_args()

    actions = [x.strip() for x in args.actions.split(",") if x.strip()]
    args.output_dir.mkdir(parents=True, exist_ok=True)
    rows, names, missing = [], [], []

    for action in actions:
        path = args.input_dir / f"{action}.png"
        if not path.exists():
            missing.append(action)
            continue
        frames = split_strip(path, args.frames_per_action)
        rows.append([fit_frame(f, args.frame_width, args.frame_height) for f in frames])
        names.append(action)

    if missing and not args.allow_missing:
        raise SystemExit("Missing strips: " + ", ".join(f"{x}.png" for x in missing)
                         + ". Add them or use --allow-missing.")
    if not rows:
        raise SystemExit("No action strips found.")

    cols = args.frames_per_action
    fw, fh = args.frame_width, args.frame_height
    atlas = Image.new("RGBA", (cols * fw, len(rows) * fh), (0, 0, 0, 0))
    animations = {}
    for r, (name, frames) in enumerate(zip(names, rows)):
        for c, frame in enumerate(frames):
            atlas.alpha_composite(frame, (c * fw, r * fh))
        animations[name] = {
            "row": r, "frames": cols, "frameWidth": fw, "frameHeight": fh,
            "loop": name not in {"flip"}
        }

    atlas_path = args.output_dir / "sprite_atlas.png"
    atlas.save(atlas_path, optimize=True)
    manifest = {
        "image": atlas_path.name, "columns": cols, "rows": len(names),
        "frameWidth": fw, "frameHeight": fh,
        "width": cols * fw, "height": len(names) * fh,
        "animations": animations,
        "notes": [
            "Rows are zero-indexed from the top.",
            "Each source strip is split into equal-width frames.",
            "Frames are horizontally centered and bottom-aligned.",
            "Inspect results: this script cannot fix malformed generated poses.",
            "Adapt manifest property names to your animation player's schema."
        ]
    }
    manifest_path = args.output_dir / "sprite_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Atlas: {atlas_path} ({atlas.width}x{atlas.height})")
    print(f"Manifest: {manifest_path}")
    print(f"Actions: {len(names)}; total frames: {len(names) * cols}")

if __name__ == "__main__":
    main()
