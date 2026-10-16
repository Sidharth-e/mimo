import { describe, expect, it } from "vitest";
import { PET_SCALE, animationClassName, petStylesheet } from "./keyframes";
import { parsePetManifest } from "./manifest";

const pet = parsePetManifest({
  id: "mimo-pet",
  displayName: "Mimo",
  spritesheet: "spritesheet.webp",
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  animations: {
    idle: { row: 0, frames: 6, loopMs: 5500 },
    greet: { row: 3, frames: 4, loopMs: 700, iterations: 2 },
    gaze: { row: 9, frames: 16, loopMs: 1000 },
  },
});

const css = petStylesheet(pet, "/assets/pets/mimo/spritesheet.webp");

describe("the spritesheet rule", () => {
  it("sizes the sprite to one scaled frame", () => {
    expect(css).toContain("width: calc(192px * var(--pet-scale))");
    expect(css).toContain("height: calc(208px * var(--pet-scale))");
  });

  it("scales the background by the sheet width and lets auto derive the height", () => {
    expect(css).toContain("background-size: calc(1536px * var(--pet-scale)) auto");
  });

  it("references the bundled sheet url", () => {
    expect(css).toContain('url("/assets/pets/mimo/spritesheet.webp")');
  });

  it("ships a 0.75 default scale token", () => {
    expect(PET_SCALE).toBe(0.75);
  });

  it("defines the scale token inside the rule, so it cannot collapse to zero width", () => {
    expect(css).toContain("--pet-scale: 0.75");
  });
});

describe("one keyframes block per animation", () => {
  it("emits evenly spaced selectors, one per frame, excluding the last", () => {
    // 6 frames -> 0, 16.6667, 33.3333, 50, 66.6667, 83.3333
    // Anchored on the newline+indent: a bare `toContain("0% {")` is satisfied by the
    // substring inside `50% {`, so it would not notice a generator that dropped the
    // frame-0 keyframe entirely — and the UA would then synthesize 0% from the
    // underlying value, posing greet (row 3) and gaze (row 9) as row 0 for the first
    // 1/N of every loop.
    expect(css).toContain("@keyframes pet-anim-idle {\n  0% { background-position: ");
    expect(css).toContain("\n  83.3333% { background-position: ");
    // No branch emits an explicit `100%` keyframe: the end-of-animation value is meant to come
    // from the class rule's static `background-position` (see "the resting frame" below), and a
    // `100% {}` here would silently take that job back.
    expect(css).not.toContain("100% {");
  });

  it("steps the position along the animation's row", () => {
    expect(css).toContain(
      "background-position: calc(-192px * var(--pet-scale) * 2) calc(-208px * var(--pet-scale) * 0)",
    );
  });

  it("wraps the 16-frame gaze strip from row 9 into row 10", () => {
    expect(css).toContain(
      "background-position: calc(-192px * var(--pet-scale) * 0) calc(-208px * var(--pet-scale) * 10)",
    );
  });

  it("uses step-end so each interval holds the frame that opened it", () => {
    expect(css).toContain("step-end");
    expect(css).not.toContain("steps(");
  });
});

describe("iteration counts", () => {
  it("loops forever when iterations is absent", () => {
    // Anchored on the line ending. A bare `toContain` matches the shorthand's prefix alone, so
    // it would not notice tokens appended after it — and `animation` *is* a shorthand, so any
    // trailing token silently changes the animation.
    expect(css).toContain(
      "animation: pet-anim-idle calc(5500ms * var(--pet-slowdown, 1)) step-end infinite;\n}",
    );
  });

  it("honours a declared iteration count", () => {
    expect(css).toContain(
      "animation: pet-anim-greet calc(700ms * var(--pet-slowdown, 1)) step-end 2;\n}",
    );
  });
});

describe("the resting frame", () => {
  it("rests a clocked multi-row animation on its true last cell", () => {
    // `gaze` is 16 frames starting at row 9, so its last frame wraps to row 10, column 7. The
    // load-bearing term is the *y* one — the resting position must stay in gaze's own rows.
    // This is a **generator** invariant, not a runtime one, and it should be honest about that:
    // a clocked `gaze` is unreachable in the app (the bundled manifest declares it `loopMs: 0`,
    // taking the static branch) and nothing else can undrive a clocked rule — no
    // `animation-play-state`, no writer of `--pet-slowdown: 0`, and `globals.css`'s
    // reduce-motion carve-out is `*:not(.pet-sprite)`, so the sprite keeps animating.
    // It earns its place because it is the only assertion that proves the rest index goes
    // through `frameOffset`: a generator computing the rest as `(animation.row, frames - 1)`
    // satisfies every other assertion in this file, and the row-major wrap is otherwise
    // covered only as arithmetic in the `frameOffset` test.
    expect(css).toContain(
      ".pet-anim-gaze {\n  background-position: calc(-192px * var(--pet-scale) * 7) calc(-208px * var(--pet-scale) * 10);",
    );
  });

  it("rests a finite animation on its last frame, so the hold is the pose it ended on", () => {
    // `greet` is 4 frames of row 3, so its last frame is (3, 3). Anchored on the rule opening
    // because the identical position string also appears inside greet's own `@keyframes`
    // block: this has to prove the value sits on the *class rule*, which is what the element
    // shows once the animation ends and the shorthand's reset fill-mode holds nothing.
    expect(css).toContain(
      ".pet-anim-greet {\n  background-position: calc(-192px * var(--pet-scale) * 3) calc(-208px * var(--pet-scale) * 3);",
    );
  });
});

describe("externally driven animations", () => {
  // `idle` is declared because the schema now requires it, and it is *also* zero-length here: a
  // clocked `idle` would emit an `animation:` line and defeat this block's whole assertion. The
  // fixture needs the key at all only because of that check — `gaze` alone no longer parses.
  const clockless = petStylesheet(
    parsePetManifest({
      ...pet,
      animations: {
        idle: { row: 0, frames: 6, loopMs: 0 },
        gaze: { row: 9, frames: 16, loopMs: 0 },
      },
    }),
    "/assets/pets/mimo/spritesheet.webp",
  );

  it("emits no CSS animation for a zero-length loop", () => {
    expect(clockless).not.toContain("animation:");
  });

  it("still pins the static frame, so the sprite is not blank", () => {
    // Both axes: the x term proves the static branch cannot be blank, the y term
    // proves it honours the animation's own row (9) rather than falling back to 0.
    expect(clockless).toContain(
      "background-position: calc(-192px * var(--pet-scale) * 0) calc(-208px * var(--pet-scale) * 9)",
    );
  });
});

describe("animationClassName", () => {
  it("prefixes the manifest name", () => {
    expect(animationClassName("runLeft")).toBe("pet-anim-runLeft");
  });
});
