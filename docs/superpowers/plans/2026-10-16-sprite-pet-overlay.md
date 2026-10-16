# Sprite Pet Overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace mimo's static HUD panel with a sprite pet that idles, walks to wherever the user points, and carries the stats panel along with it.

**Architecture:** The pet and the panel become two elements inside the existing fullscreen click-through `assistant` window; all motion is CSS transforms, so the native window never moves. Sprite frames are painted as a CSS background selected by `background-position`, with the `@keyframes` generated at load from a per-pet `pet.json` manifest — no row, frame count, or animation name is hardcoded anywhere. All timing, priority, and position logic lives in pure functions so it is testable without a DOM.

**Tech Stack:** Tauri 2, React 19, TypeScript, zustand, TanStack Query, Tailwind v4, zod 4, Vitest (added by Task 1).

**Spec:** `docs/superpowers/specs/2026-10-16-sprite-pet-overlay-design.md`

**Scope:** Phases 1–3 of the spec (§11): foundation, locomotion, panel-rides. Phases 4–6 (mood, wander, gaze) are additive on top of this and are **not** in this plan — they get a follow-on plan once this lands. Nothing here forecloses them: the manifest already declares `gaze`, the state machine already returns a tone-driven result, and roaming is one more way to produce a target.

## Global Constraints

- **No animation dependency.** No framer-motion, Lottie, or sprite library. CSS only (spec §6; verified absent from `package.json`).
- **CSP is `img-src 'self' data:`.** Pet art is bundled under `src/assets/` and imported. It is never fetched at runtime (spec §8.4).
- **Atlas grid:** frame cells `192 × 208`, `8` columns. A sheet is 9 rows (v1) or 11 rows (v2, rows 9–10 hold 16 gaze frames). Geometry is **declared by the manifest**, never inferred (spec §8.2).
- **Pet scale:** `0.75` → a `144 × 156` display box, in a single `--pet-scale` token (spec §8.3).
- **Only the MIT in-repo default sheet may ship.** Pets from `openpets.dev/pets/…` are local experimentation only and must never be committed (spec §14).
- **`prefers-reduced-motion`:** the pet is a scoped exception to the global kill rule; roaming is disabled for those users (spec §10.5).
- **`ignore_cursor_events` keeps exactly one owner** — `useAssistant.ts`'s `setInteractive(open || hasPending)`. The pet adds no second writer in phases 1–3 (spec §9).
- **Primary monitor only.** `fit_to_primary_monitor` sizes the assistant window to one display (spec §8.1).
- **Tone thresholds are shared, not duplicated:** `WARN_PERCENT = 70`, `HOT_PERCENT = 90`, `WARN_CELSIUS = 80`, `HOT_CELSIUS = 92`. There is exactly one tone module, `src/features/hud/tone.ts`. The pet consumes `aggregateTone` from it; `Hud.tsx` keeps its per-gauge `toneFor` calls, which legitimately differ per axis. No threshold is written inline anywhere (spec §10.1).
- **Grid coordinates** are `0–1000` per axis and render as `x/10` percent. Clamp anything arriving from Rust.
- **Commits:** one per task, at the end, as shown in each task's final step.

## Execution Notes

Two rules that override the per-task commands below wherever they disagree (rulings R4 and R7 in the execution ledger).

**pnpm is the authoritative installer.** `pnpm-lock.yaml` is tracked and `node_modules` is pnpm-laid-out. Use `pnpm add`, `pnpm test`, `pnpm build`. Never `npm install` — it writes a `package-lock.json` and an npm-flavoured `node_modules` beside pnpm's, and the two then drift. Wherever this plan says `npm`, read `pnpm`.

**No task runs the app.** `pnpm tauri dev` compiles Rust, opens a GUI window, and blocks — and nobody reviewing a diff can judge whether a pet *looks* right. Automated evidence for every task is `pnpm test` plus `pnpm exec tsc --noEmit` (Task 11 adds `cargo check`). The "Run: `pnpm tauri dev`" steps below specify what a **human** should verify, not what an implementer runs; each is copied verbatim into the manual acceptance checklist handed over at the end.

## Review Focus

Five input classes the spec implies but no task's tests would otherwise cover. Each line names the behavior a reasonable person expects; the test that pins it is in the task named.

1. **A manifest that disagrees with the actual art** — hand-authored pet sheets are the whole point of goal 6, so a `pet.json` naming a row the sheet does not have, or `frames: 0`, is a normal event, not a corrupt state. The app must fail loudly on a malformed manifest and degrade to `idle` on a missing animation, never emit a stylesheet that leaves a blank or crashing sprite. A sheet's height is the one piece of geometry a manifest could name a bad row from, so it is declared as `rows` and checked at parse; the bundled manifest's `rows` is pinned against the real image. *(Task 1, Task 3)*
2. **`temperature: null`** on a machine with no readable sensor. It must drop out of the tone aggregate rather than count as `0` — a null sensor is not a reading of zero. **Note for reviewers: this cannot be pinned by an assertion through `aggregateTone`'s interface, and its absence is not a coverage gap.** `0 °C` ranks `"ok"` against `WARN_CELSIUS`/`HOT_CELSIUS`, and `"ok"` is the identity element of a worst-of maximum, so "null dropped" and "null read as `0`" produce identical output for every possible input — the two implementations are extensionally equal, and no test or run can tell them apart. Verified by construction at the skip in `tone.ts`, not by test. An earlier draft of this line claimed such a machine "reads as permanently calm" — that was false, since cpu and memory still reach warn and hot on their own axes. *(Task 4)*
3. **The cursor poll returning `null`** while in `following` mode (no display server, or an invoke error). The pet must hold its last position or fall back home; it must not disappear or compute a `NaN` into a CSS custom property. *(Task 5)*
4. **An out-of-range `GridPoint` from Rust** (`x > 1000`, or negative). Position must clamp to the stage so the pet cannot be flung off-screen by a bad coordinate. *(Task 5)*
5. **A pet whose sheet has no `gaze` row** — the v1 sheet already in the working tree. Nothing in phases 1–3 may assume gaze exists, and the pet must load, idle, and walk correctly without it. *(Task 8)*

---

### Task 1: Test harness + pet manifest schema and loader

mimo has no test runner; the manifest loader is the first thing worth testing, so the harness is folded in here (Vitest, node environment — every unit under test in this plan is a pure function).

**Files:**
- Modify: `package.json` (add `vitest` devDependency, add a `test` script)
- Create: `vitest.config.ts`
- Create: `src/features/pet/manifest.ts`
- Test: `src/features/pet/manifest.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type PetAnimation = { row: number; frames: number; loopMs: number; iterations?: number }`
  - `type PetManifest = { id: string; displayName: string; spritesheet: string; frameWidth: number; frameHeight: number; columns: number; rows?: number; animations: Record<string, PetAnimation> }`
  - `parsePetManifest(json: unknown): PetManifest` — throws `ZodError` on a malformed manifest, on an animation that runs past a declared `rows`, and on a pet that does not declare `idle`
  - `animationAt(pet: PetManifest, name: string): PetAnimation | null` — `null` when absent, so callers fall back
  - `frameOffset(pet: PetManifest, animation: PetAnimation, index: number): { row: number; column: number }` — row-major, wrapping into the row below
  - `IDLE_FALLBACK = "idle"` — and `parsePetManifest` guarantees it resolves, so `animationAt(pet, IDLE_FALLBACK)` is never `null` for a parsed pet

Three notes on the shape, all ruled in the execution ledger:

- **`idle` is required, because `IDLE_FALLBACK` is the name every unknown animation resolves to.** The fallback exists so a pet that does not declare the animation a caller asked for still animates; if the pet does not declare `idle` either, that fallback is itself a miss and the sprite renders a class with no rule — frozen on one cell, silently, since a frozen frame is a valid frame. The check is independent of `rows` and runs whether or not the sheet height is declared. It is also the check an author swapping in original art most needs, because the failure is otherwise invisible.
- **`rows` is optional, and it is what makes Review Focus 1 detectable.** The manifest already declares every other piece of geometry; the sheet's *height* was the one it did not, and it is the fact that decides whether a hand-authored `row` points at real art. Declared, an animation running past the last row fails loudly at parse. Absent, the manifest keeps the spec's own documented shape (§8.2) and no check runs — so the bundled `pet.json` declares it (Task 3) and a hand-authored pet inherits it by copying that file.
- **`loopMs` accepts `0`** (spec §8.2's gaze entry): `0` means "not clock-driven — the frame is chosen externally", not "invalid". The generator's `loopMs === 0` branch is Task 2's.

- [ ] **Step 1: Add Vitest**

```bash
pnpm add -D vitest
```

Add to `package.json` scripts: `"test": "vitest run"`.

Create `vitest.config.ts` (node environment is correct — no DOM is used by any unit in this plan):

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
```

- [ ] **Step 2: Write the failing test**

Create `src/features/pet/manifest.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { IDLE_FALLBACK, animationAt, frameOffset, parsePetManifest } from "./manifest";

const v2 = {
  id: "mimo-pet",
  displayName: "Mimo",
  spritesheet: "spritesheet.webp",
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  rows: 11,
  animations: {
    idle: { row: 0, frames: 6, loopMs: 5500 },
    greet: { row: 3, frames: 4, loopMs: 700, iterations: 2 },
    gaze: { row: 9, frames: 16, loopMs: 0 },
  },
};

describe("parsePetManifest", () => {
  it("accepts a well-formed manifest", () => {
    expect(parsePetManifest(v2).animations.idle.frames).toBe(6);
  });

  it("accepts loopMs: 0, which is not clock-driven", () => {
    const pet = parsePetManifest(v2);
    expect(pet.animations.gaze.loopMs).toBe(0);
    expect(pet.animations.gaze).toEqual({ row: 9, frames: 16, loopMs: 0 });
  });

  it("rejects frames: 0", () => {
    const bad = { ...v2, animations: { idle: { row: 0, frames: 0, loopMs: 100 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a missing columns field", () => {
    const bad = { ...v2 } as Record<string, unknown>;
    delete bad.columns;
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a non-integer row", () => {
    const bad = { ...v2, animations: { idle: { row: 1.5, frames: 6, loopMs: 100 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects an animation whose last frame runs off a declared sheet", () => {
    // gaze spans rows 9-10, so a sheet declaring 10 rows (0-9) cannot hold it.
    const bad = { ...v2, rows: 10 };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a pet that does not declare idle, the fallback name", () => {
    // `IDLE_FALLBACK` is what every undeclared animation name resolves to, so a pet without
    // `idle` has no reachable steady state — and the failure is silent, because the sprite
    // would freeze on one valid-looking cell with no animation ever applied. The check runs
    // whether or not `rows` is declared.
    const bad = { ...v2, animations: { greet: { row: 3, frames: 4, loopMs: 700 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
    const badWithoutRows = { ...bad } as Record<string, unknown>;
    delete badWithoutRows.rows;
    expect(() => parsePetManifest(badWithoutRows)).toThrow(ZodError);
  });

  it("accepts that same animation when no row count is declared", () => {
    const withoutRows = { ...v2 } as Record<string, unknown>;
    delete withoutRows.rows;
    expect(parsePetManifest(withoutRows).rows).toBeUndefined();
  });
});

describe("animationAt", () => {
  it("returns the animation when declared", () => {
    expect(animationAt(parsePetManifest(v2), "idle")?.row).toBe(0);
  });

  it("returns null for an undeclared animation, so the caller can fall back", () => {
    expect(animationAt(parsePetManifest(v2), "slump")).toBeNull();
  });

  it("names the animation a caller falls back to, and it is always declared", () => {
    expect(IDLE_FALLBACK).toBe("idle");
    expect(animationAt(parsePetManifest(v2), IDLE_FALLBACK)).not.toBeNull();
  });
});

describe("frameOffset", () => {
  it("walks a single-row animation along its row", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.idle, 2)).toEqual({ row: 0, column: 2 });
  });

  it("wraps a 16-frame strip starting at row 9 into row 10", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.gaze, 7)).toEqual({ row: 9, column: 7 });
    expect(frameOffset(pet, pet.animations.gaze, 8)).toEqual({ row: 10, column: 0 });
    expect(frameOffset(pet, pet.animations.gaze, 15)).toEqual({ row: 10, column: 7 });
  });

  it("starts at the animation's own row and column 0", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.greet, 0)).toEqual({ row: 3, column: 0 });
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test`
Expected: FAIL — `Cannot find module './manifest'`.

- [ ] **Step 4: Implement `src/features/pet/manifest.ts`**

Use zod 4, matching the existing parse-at-the-boundary pattern in `src/lib/schemas.ts`. The wrap is a single arithmetic step: treat the row start as a linear index into a grid `columns` wide.

```ts
import { z } from "zod";

export const petAnimationSchema = z.object({
  row: z.number().int().min(0),
  frames: z.number().int().min(1),
  loopMs: z.number().int().min(0),
  iterations: z.number().int().min(1).optional(),
});
export type PetAnimation = z.infer<typeof petAnimationSchema>;

export const petManifestSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1),
    spritesheet: z.string().min(1),
    frameWidth: z.number().int().min(1),
    frameHeight: z.number().int().min(1),
    columns: z.number().int().min(1),
    rows: z.number().int().min(1).optional(),
    animations: z.record(z.string(), petAnimationSchema),
  })
  .superRefine((pet, ctx) => {
    // `IDLE_FALLBACK` is what every animation name a pet does not declare resolves to, so a
    // pet without `idle` has no reachable steady state: `animationAt(pet, IDLE_FALLBACK)`
    // returns null, `PetSprite` then renders its fallback class anyway, and the sprite
    // freezes on a single cell with no animation ever applied — silently, because a frozen
    // frame is a valid frame. Requiring the key here is what makes the fallback's guarantee
    // real, and it is the check an author swapping in original art most needs.
    if (pet.animations.idle === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["animations", "idle"],
        message: "every pet must declare `idle`, the fallback for unknown animation names",
      });
    }

    // Only checkable when the sheet's height is declared; an undeclared height is the
    // spec's own manifest shape (spec §8.2) and must keep parsing.
    if (pet.rows === undefined) return;
    for (const [name, animation] of Object.entries(pet.animations)) {
      const { row } = frameOffset(pet, animation, animation.frames - 1);
      if (row >= pet.rows) {
        ctx.addIssue({
          code: "custom",
          path: ["animations", name],
          message: `runs to row ${row}, past the declared ${pet.rows}-row sheet`,
        });
      }
    }
  });
export type PetManifest = z.infer<typeof petManifestSchema>;

/** Played when a requested animation is not declared by this pet. */
export const IDLE_FALLBACK = "idle";

export function parsePetManifest(json: unknown): PetManifest {
  return petManifestSchema.parse(json);
}

export function animationAt(pet: PetManifest, name: string): PetAnimation | null {
  return pet.animations[name] ?? null;
}

/** `index` must be within `[0, animation.frames)` — callers modulo it; `frames` is carried, not consulted. */
export function frameOffset(
  pet: PetManifest,
  animation: PetAnimation,
  index: number,
): { row: number; column: number } {
  const linear = animation.row * pet.columns + index;
  return { row: Math.floor(linear / pet.columns), column: linear % pet.columns };
}
```

Three details worth stating: the row check reuses `frameOffset` rather than re-deriving the last row with its own arithmetic, so the validator and the renderer cannot disagree about where an animation ends; `superRefine` sits on the object rather than on `petAnimationSchema` because only the parent knows `columns` and `rows`; and the `idle` check sits *above* the `rows === undefined` early return, because a pet that declares no sheet height must still be rejected for having no fallback name — the two checks are independent, and folding the second behind the first would silently exempt the spec's own v1 manifest shape.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test`
Expected: PASS, 13 tests.

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-lock.yaml vitest.config.ts src/features/pet/manifest.ts src/features/pet/manifest.test.ts
git commit -m "feat: add vitest and the pet manifest schema"
```

---

### Task 2: Stylesheet generator

Turns a manifest into CSS. This is the only place that knows what a sprite sheet looks like, and it is a pure function, so the whole rendering contract is testable as a string.

**Files:**
- Create: `src/features/pet/keyframes.ts`
- Test: `src/features/pet/keyframes.test.ts`

**Interfaces:**
- Consumes: `PetManifest`, `PetAnimation`, `frameOffset` from Task 1.
- Produces:
  - `PET_SCALE = 0.75`
  - `petStylesheet(pet: PetManifest, spritesheetUrl: string): string` — a complete CSS block: a `.pet-sprite` rule, one class per animation, and one `@keyframes` per animation
  - `ANIMATION_CLASS_PREFIX = "pet-anim-"`
  - `animationClassName(name: string): string` — `"idle"` → `"pet-anim-idle"`

**The two things the implementer cannot derive** (spec §8.3), stated here so they are not guessed:

- **Scaling needs no sheet height.** `background-size: calc(<columns × frameWidth>px * var(--pet-scale)) auto` — `auto` derives the height from the image's own aspect ratio, so the manifest never has to declare how many rows the sheet has. Positions use the same factor: `calc(-<frameWidth>px * var(--pet-scale) * <column>)`.
- **Stepping needs `step-end`, not `steps(N)`.** Emit `frames` keyframe selectors at `i/frames × 100%` for `i = 0 … frames-1`, and give the animation `animation-timing-function: step-end`. Each interval then holds the frame that opened it, so the final keyframe's value fills forward to the end of the animation — which is the closing hold the last frame needs *while the animation runs*. `steps(N)` does not do this, and the name invites the wrong assumption: it applies its step function *within* each interval rather than holding a keyframe's value flat across it, so the position slides between keyframe instants instead of resting on them. Measured at 6 frames over 600ms: a bare `step-end` holds each of the six frames for a full 100ms, whereas `steps(6)` shows an interpolated position at t=90 (`-160px`, between frames 0 and 1) and at t=190 (`-352px`, five-sixths of the way from frame 1 to 2), with its last interval sliding back toward the underlying value.
- **Every clocked animated class rule states where the sprite rests, and this is not a nicety.** Give each clocked `pet-anim-*` rule a static `background-position` set to that animation's **last** frame, alongside its `animation` shorthand. That property is what the element shows whenever the animation is not driving it:
  - A **finite** animation (`greet`, `alert`, `slump`) ends. `animation-fill-mode` governs what happens then, and the `animation` shorthand resets it to `none`. With `none` the element reverts to `background-position`'s *cascaded* value — so if the rule sets none, that is the initial `0% 0%`, cell (row 0, column 0), i.e. the `idle` row's first frame: a finished slump **stands the pet up** and leaves it there, because the class never changes while the tone holds and a finished animation does not restart. `animation-fill-mode: forwards` does **not** repair this on its own, and that is the trap: with no explicit `100%` keyframe the UA *synthesizes* `to` from that same cascaded value, so `forwards` holds exactly what `none` reverts to — a behaviourally inert change, and measured as one. Setting the value in the rule fixes the hold, and it agrees with the last interval rather than fighting it: `step-end` already holds frame `frames-1` from `(frames-1)/frames` through `100%`, so the pose does not change as the animation ends.
  - An **infinite** animation needs no repair at the boundary, and the distinction is worth stating because the declaration *looks* like a boundary fix. The synthesized `to` is never instantiated for an infinite animation: at the iteration boundary the animation has already advanced to the next iteration's progress `0`, which is that animation's own frame 0 with or without the declaration — measured in a headless engine, where the loop boundary shows the next lap's frame 0 either way. What the declaration buys there is narrower and still worth having: any state where nothing drives the element shows a pose from that animation's *own* row rather than the initial cell (0,0).
  - The `loopMs: 0` branch is the **exception**, and correctly so — it pins frame `0`, not the last frame, because a zero-length loop's frame is chosen externally rather than by the clock.

  One consequence is a rule about the *art*, not the code, so state it plainly: **a finite animation rests on its last frame, so its row must end on the pose the design wants held.** The prototype sheet's slump row is a slump-*and-recover* arc whose last frame is upright again, so the manifest declares `slump` over its first five frames — ending on the deepest slump — rather than all eight; see Task 3. Anyone swapping in original art must either end the row on the held pose or trim `frames` to it. Note that trimming changes the *cadence* if `loopMs` is left alone: row 5's eight frames at 1220ms is 152.5ms/frame, five frames at 1220ms is 244ms/frame. That is a pace judgement for a human (Step 6), not something this plan should decide. Mind the comparator, because it is easy to misstate: the gesture's *total* length is 2 × 1220ms either way — the same as the untrimmed eight-frame version — so keeping 1220 changes the pace, not the duration. Against the alternative of scaling `loopMs` to 762 (152.5 × 5, and 762 rather than 762.5 because `loopMs` is `z.number().int()`), each pose lasts 244ms instead of 152.5ms.

- [ ] **Step 1: Write the failing test**

Create `src/features/pet/keyframes.test.ts`:

```ts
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
    // No branch emits an explicit 100% keyframe, deliberately — see "the resting frame"
    // below. The end-of-animation value is meant to come from the class rule's static
    // `background-position`, and a `100% {}` here would silently take that job back.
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
    // Anchored on the line ending. A bare `toContain("… step-end infinite")` is satisfied
    // by a prefix, so it would not notice trailing tokens appended to the shorthand — and
    // `animation` *is* a shorthand, so any trailing token silently changes the animation.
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
  it("rests an infinite animation in its own rows, not on cell (0,0)", () => {
    // `gaze` is 16 frames of row 9, so its last frame is index 15: row 9 + floor(15/8) =
    // row 10, column 15 % 8 = 7. The load-bearing term is the *y* one — the resting position
    // must stay in gaze's own rows. This is not about the loop boundary: the synthesized `to`
    // is never instantiated for an infinite animation, because at the boundary the iteration
    // has already advanced to progress 0, which is the row's frame 0 either way. What it pins
    // is that an element nothing is driving shows a pose from this animation's row.
    expect(css).toContain(
      ".pet-anim-gaze {\n  background-position: calc(-192px * var(--pet-scale) * 7) calc(-208px * var(--pet-scale) * 10);",
    );
  });

  it("rests a finite animation on its last frame, so the hold is the pose it ended on", () => {
    // `greet` is 4 frames of row 3, so its last frame is (3, 3). Anchored on the rule
    // opening, because the identical position string also appears inside greet's own
    // `@keyframes` block and a bare `toContain` cannot tell the two apart — this has to
    // prove the value sits on the *class rule*, which is what the element cascades to once
    // the animation ends.
    expect(css).toContain(
      ".pet-anim-greet {\n  background-position: calc(-192px * var(--pet-scale) * 3) calc(-208px * var(--pet-scale) * 3);",
    );
  });
});

describe("externally driven animations", () => {
  // `idle` is declared because the schema requires it (Task 1), and it is *also* zero-length
  // here: a clocked `idle` would emit an `animation:` line and defeat this block's assertion.
  // Spreading `pet` copies id and geometry but *replaces* `animations`, so a `gaze`-only
  // record no longer parses — the fixture needs the key at all only because of that check.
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test src/features/pet/keyframes.test.ts`
Expected: FAIL — `Cannot find module './keyframes'`.

- [ ] **Step 3: Implement `src/features/pet/keyframes.ts`**

`--pet-scale` is the single scale token from the Global Constraints; `--pet-slowdown` is the reduced-motion multiplier that globals.css raises to `2` (Task 6), defaulting to `1`.

```ts
import { frameOffset, type PetAnimation, type PetManifest } from "./manifest";

export const PET_SCALE = 0.75;
export const ANIMATION_CLASS_PREFIX = "pet-anim-";

export function animationClassName(name: string): string {
  return `${ANIMATION_CLASS_PREFIX}${name}`;
}

/** Percent selector for keyframe `index` of a `frames`-long loop, e.g. 1 of 6 -> "16.6667%". */
function selector(index: number, frames: number): string {
  return `${Number(((index / frames) * 100).toFixed(4))}%`;
}

function position(pet: PetManifest, animation: PetAnimation, index: number): string {
  const { row, column } = frameOffset(pet, animation, index);
  const x = `calc(-${pet.frameWidth}px * var(--pet-scale) * ${column})`;
  const y = `calc(-${pet.frameHeight}px * var(--pet-scale) * ${row})`;
  return `${x} ${y}`;
}

export function petStylesheet(pet: PetManifest, spritesheetUrl: string): string {
  const sheetWidth = pet.columns * pet.frameWidth;
  const rules: string[] = [
    `.pet-sprite {
  --pet-scale: ${PET_SCALE};
  width: calc(${pet.frameWidth}px * var(--pet-scale));
  height: calc(${pet.frameHeight}px * var(--pet-scale));
  background-image: url("${spritesheetUrl}");
  background-repeat: no-repeat;
  background-size: calc(${sheetWidth}px * var(--pet-scale)) auto;
}`,
  ];

  for (const [name, animation] of Object.entries(pet.animations)) {
    // A zero-length loop is not clock-driven: the frame is chosen externally (gaze is
    // selected by cursor sector, not by a timer), so there is no animation to emit —
    // only a static frame, so the sprite is not blank.
    if (animation.loopMs === 0) {
      rules.push(`.${animationClassName(name)} {
  background-position: ${position(pet, animation, 0)};
}`);
      continue;
    }

    const steps = Array.from(
      { length: animation.frames },
      (_, index) => `  ${selector(index, animation.frames)} { background-position: ${position(pet, animation, index)}; }`,
    ).join("\n");

    // A *clocked* rule states where the sprite *rests*: a static `background-position` set to
    // the animation's last frame. Without it a finished finite animation reverts to
    // `background-position`'s cascaded value — the initial `0% 0%`, cell (row 0, column 0),
    // the `idle` row's first frame — so the hot slump (§10.4) would stand the pet up,
    // motionless and never restarting, because the class does not change while the tone holds.
    // `animation-fill-mode: forwards` does not repair that, and that is the trap: with no
    // explicit `100%` keyframe the UA *synthesizes* `to` from this same cascaded value, so
    // `forwards` holds exactly what `none` reverts to — measured inert. Setting the value here
    // is what makes the hold correct, and it agrees with the last interval rather than fighting
    // it: `step-end` already holds frame N-1 from (N-1)/N through 100%, so the pose does not
    // change as the animation ends.
    // On an *infinite* rule this declaration is not a boundary fix, and it is worth saying so
    // because it reads like one. The synthesized `to` is never instantiated there: at the
    // iteration boundary the animation has already advanced to the next iteration's progress 0,
    // which is the row's frame 0 with or without this line. Its value is instead that any state
    // where nothing drives the element shows a pose from the animation's own row rather than
    // the initial cell (0,0).
    // Consequence for the art: a finite animation rests on its last frame, so its row must end
    // on the held pose — hence `slump` declares five frames, ending on the deepest slump, not
    // the row's eight that recover to upright (Task 3). The branch above is the exception: a
    // `loopMs: 0` animation pins frame 0 instead, because its frame is chosen externally.
    const rest = position(pet, animation, animation.frames - 1);

    rules.push(`.${animationClassName(name)} {
  background-position: ${rest};
  animation: ${animationClassName(name)} calc(${animation.loopMs}ms * var(--pet-slowdown, 1)) step-end ${animation.iterations ?? "infinite"};
}

@keyframes ${animationClassName(name)} {
${steps}
}`);
  }

  return rules.join("\n\n");
}
```

Three things to notice in that block:

- **The scale token is defined by the rule that uses it** (`--pet-scale: ${PET_SCALE}` on `.pet-sprite`). Every `calc()` in the stylesheet is a multiple of `var(--pet-scale)`, so if nothing defined it the sprite would compute to zero width and render as nothing. Keeping the definition here makes the generated stylesheet self-contained and means the token cannot drift from `PET_SCALE`. Note that this also makes it **un-overridable from an ancestor**: an element's own declaration beats an inherited one, so setting `--pet-scale` on a wrapper does nothing — a bigger pet needs a rule matching the sprite element, or a different `PET_SCALE`. `--pet-slowdown` is the opposite case, because it is only ever *read* with a fallback, which is what lets Task 6's `:root` rule reach it.
- **The `animation` shorthand names its own keyframes block** (`pet-anim-idle`), so one name drives the class, the animation, and the `@keyframes` — they cannot drift apart.
- **Exactly one `pet-anim-*` class may be applied at a time.** A clocked class sets the `animation` shorthand, which owns `background-position`; so pairing `pet-anim-gaze` with `pet-anim-idle` makes the gaze position dead, and pairing two clocked classes yields whichever the manifest happened to declare last. Every sprite element therefore composes as `pet-sprite` plus **one** animation class — which is what Task 8's `PetSprite` does, and any later crossfade between animations has to swap the class rather than stack them.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test src/features/pet/keyframes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/keyframes.ts src/features/pet/keyframes.test.ts
git commit -m "feat: generate pet sprite stylesheet from the manifest"
```

---

### Task 3: Bundle the pet art

The MIT sheet is the only asset that is both permissively licensed and gaze-capable (spec §14). It is bundled, not fetched, because the CSP forbids runtime fetch.

**Files:**
- Create: `src/assets/pets/mimo/spritesheet.webp`
- Create: `src/assets/pets/mimo/pet.json`
- Create: `src/assets/pets/mimo/LICENSE-openpets.txt`
- Create: `src/assets/pets/mimo/README.md`

**Interfaces:**
- Consumes: `PetManifest` shape from Task 1.
- Produces: a bundled pet asset other tasks import. Task 8 imports it as
  `import petJson from "../../assets/pets/mimo/pet.json"` and
  `import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp"`.

**Untrusted-input note:** the downloaded file is data. Fetch it into an empty scratch directory, not into a directory containing scripts, and read only its dimensions — do not extract or execute anything from it.

**Fetch by commit, not by `main`.** A binary gets committed into this repo, so the repo should record exactly which revision those bytes came from — fetching `main` would make a rebuild months from now silently pick up different art. `4b1e0715938fe373fb2df528ef07aed9e27a4c79` was `main` when this plan was written; both URLs below were verified to return `200` with `content-length: 2241132` (sheet) and `1065` (LICENSE) at that revision.

- [ ] **Step 1: Fetch the sheet into a scratch directory**

```bash
mkdir -p /tmp/mimo-pet-art && cd /tmp/mimo-pet-art
OPENPETS_REV=4b1e0715938fe373fb2df528ef07aed9e27a4c79
curl -fsSL -o spritesheet.webp \
  "https://raw.githubusercontent.com/OpenPetsHQ/openpets/$OPENPETS_REV/apps/desktop/assets/default-pet-spritesheet.webp"
curl -fsSL -o LICENSE-openpets.txt \
  "https://raw.githubusercontent.com/OpenPetsHQ/openpets/$OPENPETS_REV/LICENSE"
```

- [ ] **Step 2: Verify the geometry before trusting it**

```bash
sips -g pixelWidth -g pixelHeight /tmp/mimo-pet-art/spritesheet.webp
shasum -a 256 /tmp/mimo-pet-art/spritesheet.webp
```

Expected: `pixelWidth: 1536`, `pixelHeight: 2288` — i.e. 8 columns × 192 and 11 rows × 208, the **v2** grid. This was verified against the pinned revision when the plan was written, so a v1 result here means the fetch did not come from the pinned revision: check `$OPENPETS_REV` before going further.

Expected checksum: `c629f34bb7496f52757898e398f47623cdf57d65ddecce062cb03663806bb536`. This is what makes the pinned revision worth pinning — it is how anyone later confirms the committed binary is the bytes that revision served, rather than trusting that a URL still resolves to the same art.

**If the height is 1872 instead, stop**: that is the v1 sheet, and it cannot gaze. The rest of this plan still works with it (see Review Focus 5), but say so rather than silently shipping an 11-row manifest against a 9-row image — ship `"rows": 9` and no `gaze` entry instead.

- [ ] **Step 3: Copy the art in and write the manifest**

```bash
mkdir -p src/assets/pets/mimo
cp /tmp/mimo-pet-art/spritesheet.webp src/assets/pets/mimo/spritesheet.webp
cp /tmp/mimo-pet-art/LICENSE-openpets.txt src/assets/pets/mimo/LICENSE-openpets.txt
```

Create `src/assets/pets/mimo/pet.json` (values from spec §8.2):

```json
{
  "id": "mimo-pet",
  "displayName": "Mimo",
  "spritesheet": "spritesheet.webp",
  "frameWidth": 192,
  "frameHeight": 208,
  "columns": 8,
  "rows": 11,
  "animations": {
    "idle": { "row": 0, "frames": 6, "loopMs": 5500 },
    "runRight": { "row": 1, "frames": 8, "loopMs": 1060 },
    "runLeft": { "row": 2, "frames": 8, "loopMs": 1060 },
    "greet": { "row": 3, "frames": 4, "loopMs": 700, "iterations": 2 },
    "alert": { "row": 4, "frames": 5, "loopMs": 840, "iterations": 2 },
    "slump": { "row": 5, "frames": 5, "loopMs": 1220, "iterations": 2 },
    "waiting": { "row": 6, "frames": 6, "loopMs": 1100 },
    "working": { "row": 7, "frames": 6, "loopMs": 820 },
    "thinking": { "row": 8, "frames": 6, "loopMs": 1030 },
    "gaze": { "row": 9, "frames": 16, "loopMs": 0 }
  }
}
```

**Why `slump` declares five frames, not the row's eight.** The prototype sheet's row 5 is a slump-*and-recover* arc: frames 0–1 upright, 2–3 lowering as the head bows, 4 the deepest slump, 5–6 rising, 7 upright again. It was drawn as an entrance, so its last frame is the pose it *started* from. But §10.4 makes the hot-machine slump a **steady state** — the pet slumps *where it is* and stays there — and a finite animation holds its last frame (Task 2). Over the full row that hold is upright, i.e. the pet visibly stands back up and freezes, which is exactly the failure Task 8's Step 6 tells the human to report. Trimming to five frames ends the animation on frame 4, the deepest slump, and needs no new machinery: `frames` is already how the manifest describes a row. The general rule this is an instance of is in Task 2 — a finite animation's row must end on the pose to be held — and it is worth carrying into the original art, where it is cheaper to draw the row that way than to trim it later.

Create `src/assets/pets/mimo/README.md` recording provenance: the sheet is
`default-pet-spritesheet.webp` from `OpenPetsHQ/openpets` at revision
`4b1e0715938fe373fb2df528ef07aed9e27a4c79`, MIT, used as prototype art only and
to be replaced by original art. Note that `music-player-buddy/` in the repo root
is a catalog pet from `openpets.dev` and **must not ship** — it is a 1536 × 1872
v1 sheet (9 rows, no gaze), and its `pet.json` is OpenPets' *catalog* manifest
(id, description, category), a different shape from the sheet-geometry manifest
this plan defines.

- [ ] **Step 4: Verify the manifest parses and matches the art**

Run: `pnpm test`
Expected: PASS — the existing suite is unaffected.

Then add two tests to `src/features/pet/manifest.test.ts` that pin the real
asset, so a hand-edited `pet.json` cannot silently drift out of the sheet's
bounds (Review Focus 1):

```ts
import bundledPet from "../../assets/pets/mimo/pet.json";

it("declares its sheet's height, so the schema can check it", () => {
  expect(parsePetManifest(bundledPet).rows).toBe(11);
});

it("the bundled manifest stays inside a v2 sheet's grid", () => {
  // `rows: 11` is what the schema checks; this pins it against the real image,
  // which the schema cannot see.
  const pet = parsePetManifest(bundledPet);
  for (const animation of Object.values(pet.animations)) {
    const last = frameOffset(pet, animation, animation.frames - 1);
    expect(last.row).toBeLessThan(11);
    expect(last.column).toBeLessThan(8);
  }
});
```

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/assets/pets/mimo
git add src/features/pet/manifest.test.ts
git commit -m "feat: bundle the MIT default pet sheet and manifest"
```

---

### Task 4: The tone aggregate

There is one tone module and one set of thresholds (spec §10.1), and the pet needs a single verdict across all three axes. This adds that aggregate to the existing module. It is **not** an extraction from `Hud.tsx` — the panel computes each axis independently and keeps doing so, because its gauges genuinely differ per axis.

**Files:**
- Modify: `src/features/hud/tone.ts`
- Test: `src/features/hud/tone.test.ts` (create)

**Interfaces:**
- Consumes: `SystemStats` from `src/lib/schemas.ts`.
- Produces: `aggregateTone(stats: SystemStats | undefined): Tone` — `"ok"` when stats are absent; otherwise the worst of the three axes, skipping temperature when it is `null`.

- [ ] **Step 1: Write the failing test**

Create `src/features/hud/tone.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { aggregateTone } from "./tone";

const base = { cpuUsage: 10, memoryUsed: 1, memoryTotal: 100, temperature: null };

describe("aggregateTone", () => {
  it("reads ok when nothing is loaded", () => {
    expect(aggregateTone(base)).toBe("ok");
  });

  it("reports the worst axis, not the first", () => {
    expect(aggregateTone({ ...base, cpuUsage: 75, memoryUsed: 95 })).toBe("hot");
  });

  it("drops a null temperature out of the aggregate rather than reading it as 0", () => {
    expect(aggregateTone({ ...base, temperature: null, cpuUsage: 75 })).toBe("warn");
  });

  it("counts a hot temperature that the other axes do not show", () => {
    expect(aggregateTone({ ...base, temperature: 93 })).toBe("hot");
  });

  it("treats absent stats as ok", () => {
    expect(aggregateTone(undefined)).toBe("ok");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test src/features/hud/tone.test.ts`
Expected: FAIL — `aggregateTone is not a function`.

- [ ] **Step 3: Implement `aggregateTone` in `src/features/hud/tone.ts`**

Append to the existing file, reusing its `toneFor` and thresholds:

```ts
const TONE_RANK: Record<Tone, number> = { ok: 0, warn: 1, hot: 2 };

export function aggregateTone(stats: SystemStats | undefined): Tone {
  if (!stats) return "ok";

  const memoryPercent =
    stats.memoryTotal > 0 ? (stats.memoryUsed / stats.memoryTotal) * 100 : 0;

  const tones: Tone[] = [
    toneFor(stats.cpuUsage, WARN_PERCENT, HOT_PERCENT),
    toneFor(memoryPercent, WARN_PERCENT, HOT_PERCENT),
  ];
  if (stats.temperature !== null) {
    tones.push(toneFor(stats.temperature, WARN_CELSIUS, HOT_CELSIUS));
  }

  return tones.reduce((worst, tone) => (TONE_RANK[tone] > TONE_RANK[worst] ? tone : worst), "ok");
}
```

Add the `SystemStats` import to the file's imports.

`Hud.tsx` needs no change — here or in Task 10, which only reparents it and drops its drag affordance. It keeps its per-gauge `toneFor` calls, because cpu and memory are percentages while temperature is celsius, so the panel and the pet answer different questions. What they share is the thresholds and the `Tone` type, not the aggregate: a machine with a hot cpu and a cool case can legitimately show a warn panel beside a hot pet.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/hud/tone.ts src/features/hud/tone.test.ts
git commit -m "feat: share one tone aggregate between panel and pet"
```

---

### Task 5: Locomotion resolution

Where the pet should be and which way it faces, as a pure function over the existing `cursorMode`. This is `PointerCursor`'s target logic, extracted and hardened — including the clamp that Review Focus 4 asks for.

**Files:**
- Create: `src/features/pet/locomotion.ts`
- Test: `src/features/pet/locomotion.test.ts`

**Interfaces:**
- Consumes: `GridPoint` from `src/lib/schemas.ts`; `HOME_POINT` and `CursorMode` from `src/features/assistant/store.ts`.
- Produces:
  - `TRAVEL_EPSILON = 4` (grid units; below this Euclidean distance to the previous target the pet is considered arrived — see the note on vertical travel below)
  - `GRID_MAX = 1000` (the grid's upper bound per axis, from the Global Constraints)
  - `clampPoint(point: GridPoint): GridPoint`
  - `type Locomotion = { target: GridPoint; travelling: boolean; facesLeft: boolean }`
  - `resolveLocomotion(args: { mode: CursorMode; pointer: GridPoint | null; liveCursor: GridPoint | null; previous: GridPoint | null; home?: GridPoint }): Locomotion`

Resolution order is exactly `PointerCursor`'s today: `pinned` prefers `pointer`, `following` prefers `liveCursor`, `docked` is always home, and **each falls back to home when its source is `null`** (Review Focus 3).

- [ ] **Step 1: Write the failing test**

Create `src/features/pet/locomotion.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { HOME_POINT } from "../assistant/store";
import { clampPoint, resolveLocomotion } from "./locomotion";

const at = (x: number, y: number) => ({ x, y });

describe("resolveLocomotion", () => {
  it("sends a docked pet home regardless of the pointer", () => {
    const result = resolveLocomotion({
      mode: "docked", pointer: at(100, 100), liveCursor: at(200, 200), previous: null,
    });
    expect(result.target).toEqual(HOME_POINT);
    expect(result.travelling).toBe(false);
  });

  it("follows the live cursor when following", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(300, 400), previous: null,
    });
    expect(result.target).toEqual(at(300, 400));
  });

  it("holds home when the cursor poll returns null", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: null, previous: at(300, 400),
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("falls back home when pinned with no pointer", () => {
    const result = resolveLocomotion({
      mode: "pinned", pointer: null, liveCursor: null, previous: null,
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("calls a long horizontal move travel and reads its direction", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(200, 500), previous: at(100, 500),
    });
    expect(result.travelling).toBe(true);
    expect(result.facesLeft).toBe(false);
  });

  it("faces left when the target is to the left", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(100, 500), previous: at(200, 500),
    });
    expect(result.facesLeft).toBe(true);
  });

  it("is not travelling below the epsilon", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(103, 500), previous: at(100, 500),
    });
    expect(result.travelling).toBe(false);
  });

  it("counts a purely vertical move as travel", () => {
    // The rig transitions on both axes, so a straight-down cursor move still
    // slides the pet across the screen. Reading travel from x alone would pose
    // it idle while it slides — a standing glide, which is the one outcome the
    // run animations exist to prevent.
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(100, 900), previous: at(100, 100),
    });
    expect(result.travelling).toBe(true);
  });
});

describe("clampPoint", () => {
  it("clamps an out-of-range coordinate into the stage", () => {
    expect(clampPoint(at(-40, 1400))).toEqual(at(0, 1000));
  });

  it("leaves an in-range point untouched", () => {
    expect(clampPoint(at(500, 950))).toEqual(at(500, 950));
  });

  it("survives a non-finite coordinate", () => {
    expect(clampPoint(at(Number.NaN, 500))).toEqual(at(0, 500));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test src/features/pet/locomotion.test.ts`
Expected: FAIL — `Cannot find module './locomotion'`.

- [ ] **Step 3: Implement `src/features/pet/locomotion.ts`**

```ts
import { HOME_POINT, type CursorMode } from "../assistant/store";
import type { GridPoint } from "../../lib/schemas";

export const TRAVEL_EPSILON = 4;
export const GRID_MAX = 1000;

export type Locomotion = {
  target: GridPoint;
  travelling: boolean;
  facesLeft: boolean;
};

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(GRID_MAX, Math.max(0, value));
}

export function clampPoint(point: GridPoint): GridPoint {
  return { x: clampAxis(point.x), y: clampAxis(point.y) };
}

export function resolveLocomotion(args: {
  mode: CursorMode;
  pointer: GridPoint | null;
  liveCursor: GridPoint | null;
  previous: GridPoint | null;
  home?: GridPoint;
}): Locomotion {
  const home = args.home ?? HOME_POINT;

  const raw =
    args.mode === "pinned" && args.pointer
      ? args.pointer
      : args.mode === "following" && args.liveCursor
        ? args.liveCursor
        : home;

  const target = clampPoint(raw);
  const previous = args.previous ? clampPoint(args.previous) : null;

  return {
    target,
    travelling:
      previous !== null &&
      Math.hypot(target.x - previous.x, target.y - previous.y) > TRAVEL_EPSILON,
    facesLeft: previous !== null && target.x < previous.x,
  };
}
```

**A note on vertical travel.** Travel is measured over both axes, because the rig it feeds transitions on both. `travelling` reads only `x` in an earlier draft, which meant a cursor moving straight down — a real gesture, not an edge case — left `|dx|` under the epsilon and posed the pet `idle` while it glided. `facesLeft` is still an `x`-only question, and the convention plays `runLeft` mirrored by `flip = !facesLeft`, so a purely vertical move leaves `facesLeft` false and **renders** a right-facing run — visibly the same as an earlier draft's `runRight`, by the other mechanism. The sheet has no downward walk, and a rightward run cycle over a vertical glide is closer to walking than a statue sliding sideways. Phases 4–6 can revisit that if a `runDown` row ever exists.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/locomotion.ts src/features/pet/locomotion.test.ts
git commit -m "feat: resolve pet locomotion from cursor mode as a pure function"
```

---

### Task 6: The pet state machine

The priority ladder from spec §10.2 as a pure function, with edge-triggered one-shots (§10.3).

**Files:**
- Create: `src/features/pet/state.ts`
- Test: `src/features/pet/state.test.ts`

**Interfaces:**
- Consumes: `Tone` from `src/features/hud/tone.ts`.
- Produces:
  - `type PetActivity = "idle" | "thinking" | "acting" | "error"`
  - `type PetInput = { activity: PetActivity; hasPending: boolean; talking: boolean; tone: Tone; previousTone: Tone | null; travelling: boolean; suppress?: string | null }`
  - `type PetChoice = { name: string; oneShot: boolean }`
  - `resolvePetAnimation(input: PetInput): PetChoice`

`"run"` is returned for a travelling pet; the caller resolves it through `resolveSprite` using `facesLeft` from Task 5, because direction is locomotion's business, not the ladder's. **`resolveSprite` fixes the row per animation and lets `facesLeft` drive only the mirror** — the ladder names the *motion*, not the art. The row is `runLeft` and the mirror is *inverted* (`flip = !facesLeft`), because this sheet is drawn largely facing left and the mirror is therefore what turns a row to face right. An earlier version of the caller picked between `runLeft` and `runRight` *and* mirrored, which cancelled on this sheet: see the note under Task 8's sprite step and the function's own doc comment.

**Why `suppress` exists** (spec §10.3 — do not drop it): a one-shot is a CSS animation with a finite `iteration-count`, so when it finishes the element holds the pose its class rule rests on (Task 2 — the class rule's own `background-position`, set to the animation's last frame) and stops. Nothing about `talking` or a warn edge clears on its own — `talking` stays true for `TALK_TEST_DURATION_MS` (3000ms) while `greet` only runs 1400ms — so without `suppress` the pet would freeze mid-reaction and hold that pose for the rest of the trigger. `suppress` is the name of a one-shot that has already played; the ladder skips it and falls through to the rung below. The caller owns the name because only it sees `animationend`.

- [ ] **Step 1: Write the failing test**

Create `src/features/pet/state.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { resolvePetAnimation, type PetInput } from "./state";

const calm: PetInput = {
  activity: "idle", hasPending: false, talking: false,
  tone: "ok", previousTone: "ok", travelling: false,
};

describe("the priority ladder", () => {
  it("idles when nothing is happening", () => {
    expect(resolvePetAnimation(calm).name).toBe("idle");
  });

  it("puts a running tool above everything else", () => {
    const input = { ...calm, activity: "acting" as const, talking: true, tone: "hot" as const };
    expect(resolvePetAnimation(input).name).toBe("working");
  });

  it("puts thinking above a pending confirmation", () => {
    const input = { ...calm, activity: "thinking" as const, hasPending: true };
    expect(resolvePetAnimation(input).name).toBe("thinking");
  });

  it("waits while a confirmation is showing", () => {
    expect(resolvePetAnimation({ ...calm, hasPending: true }).name).toBe("waiting");
  });

  it("greets when an answer lands", () => {
    expect(resolvePetAnimation({ ...calm, talking: true }).name).toBe("greet");
  });

  it("shows greet as a one-shot and waiting as a loop", () => {
    expect(resolvePetAnimation({ ...calm, talking: true }).oneShot).toBe(true);
    expect(resolvePetAnimation({ ...calm, hasPending: true }).oneShot).toBe(false);
  });

  it("slumps on an error", () => {
    expect(resolvePetAnimation({ ...calm, activity: "error" }).name).toBe("slump");
  });

  it("slumps when the machine is hot", () => {
    expect(resolvePetAnimation({ ...calm, tone: "hot", previousTone: "hot" }).name).toBe("slump");
  });

  it("alerts on the rising warn edge only", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "ok" })).toEqual({
      name: "alert", oneShot: true,
    });
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "warn" }).name).toBe("idle");
  });

  it("does not alert again on the way down from hot", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "hot" }).name).toBe("idle");
  });

  it("runs while travelling", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true }).name).toBe("run");
  });

  it("lets a hot machine outrank travelling, so it stops to slump", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true, tone: "hot" }).name).toBe("slump");
  });

  it("lets talking outrank travelling", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true, talking: true }).name).toBe("greet");
  });

  it("waits rather than greets when a confirmation and an answer coincide", () => {
    expect(resolvePetAnimation({ ...calm, hasPending: true, talking: true }).name).toBe("waiting");
  });

  it("greets rather than slumping when an answer and an error coincide", () => {
    expect(resolvePetAnimation({ ...calm, talking: true, activity: "error" }).name).toBe("greet");
  });

  it("slumps on an error even while the machine is hot, and as a one-shot", () => {
    // The error branch sits above the hot branch, so for the same `slump` name the two
    // are distinguishable only by `oneShot` — which is exactly the bit the caller's
    // suppress gate reads to tell an entrance from a steady state.
    expect(resolvePetAnimation({ ...calm, activity: "error", tone: "hot" })).toEqual({
      name: "slump", oneShot: true,
    });
  });

  it("alerts rather than runs on a warn edge while travelling", () => {
    expect(
      resolvePetAnimation({ ...calm, tone: "warn", previousTone: "ok", travelling: true }),
    ).toEqual({ name: "alert", oneShot: true });
  });

  it("runs while travelling on a warn machine that is not on a rising edge", () => {
    // Spec §10.2 row 7's "else idle" is shorthand for the drop-through, not a bar on
    // roaming: §10.3 makes row 7 an entrance that falls through to the rungs below it,
    // and §10.4 names *hot* — not warn — as the tone that stops the pet roaming.
    expect(
      resolvePetAnimation({ ...calm, tone: "warn", previousTone: "warn", travelling: true }).name,
    ).toBe("run");
  });

  it("treats a missing previous tone as a rising edge, so a machine already warm alerts once", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: null })).toEqual({
      name: "alert", oneShot: true,
    });
  });
});

describe("one-shots fall through once they have played", () => {
  it("does not replay a spent greet", () => {
    expect(resolvePetAnimation({ ...calm, talking: true, suppress: "greet" }).name).toBe("idle");
  });

  it("falls through past the spent greet to the next rung", () => {
    const input = { ...calm, talking: true, travelling: true, suppress: "greet" };
    expect(resolvePetAnimation(input).name).toBe("run");
  });

  it("does not replay a spent alert, settling into idle", () => {
    const input = { ...calm, tone: "warn" as const, previousTone: "ok" as const, suppress: "alert" };
    expect(resolvePetAnimation(input).name).toBe("idle");
  });

  it("suppresses only the named one-shot, not a different one", () => {
    const input = { ...calm, talking: true, suppress: "alert" };
    expect(resolvePetAnimation(input).name).toBe("greet");
  });

  it("leaves looping states untouched by suppress", () => {
    const input = { ...calm, tone: "hot" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).name).toBe("slump");
  });

  it("does not replay a spent error slump, settling into idle", () => {
    const input = { ...calm, activity: "error" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).name).toBe("idle");
  });

  it("flags the error slump as an entrance and the hot slump as a steady state", () => {
    // Same animation, different reason: spec §10.3 names states 4, 5 and 7 as the
    // entrances, and row 6 is not among them.
    expect(resolvePetAnimation({ ...calm, activity: "error" }).oneShot).toBe(true);
    expect(resolvePetAnimation({ ...calm, tone: "hot" }).oneShot).toBe(false);
  });

  it("cannot suppress the hot slump, which is not an entrance", () => {
    const input = { ...calm, tone: "hot" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).oneShot).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test src/features/pet/state.test.ts`
Expected: FAIL — `Cannot find module './state'`.

- [ ] **Step 3: Implement `src/features/pet/state.ts`**

```ts
import type { Tone } from "../hud/tone";

export type PetActivity = "idle" | "thinking" | "acting" | "error";

export type PetInput = {
  activity: PetActivity;
  hasPending: boolean;
  talking: boolean;
  tone: Tone;
  /**
   * `null` means no previous reading, which counts as a rising edge: a machine that is
   * already warm when the pet first appears alerts once, because nothing has
   * acknowledged it yet.
   */
  previousTone: Tone | null;
  travelling: boolean;
  /** A one-shot that has already played and must not replay. */
  suppress?: string | null;
};

export type PetChoice = { name: string; oneShot: boolean };

export function resolvePetAnimation(input: PetInput): PetChoice {
  const spent = input.suppress ?? null;

  if (input.activity === "acting") return { name: "working", oneShot: false };
  if (input.activity === "thinking") return { name: "thinking", oneShot: false };
  if (input.hasPending) return { name: "waiting", oneShot: false };
  if (input.talking && spent !== "greet") return { name: "greet", oneShot: true };
  if (input.activity === "error" && spent !== "slump") return { name: "slump", oneShot: true };
  if (input.tone === "hot") return { name: "slump", oneShot: false };
  if (
    input.tone === "warn" &&
    input.previousTone !== "warn" &&
    input.previousTone !== "hot" &&
    spent !== "alert"
  ) {
    return { name: "alert", oneShot: true };
  }
  if (input.travelling) return { name: "run", oneShot: false };
  return { name: "idle", oneShot: false };
}
```

Two guards here are deliberate and both are load-bearing:

- `previousTone !== "hot"` — without it, a machine cooling from `hot` straight to `warn` re-triggers `alert`, and the pet celebrates a machine that is still hot.
- `spent !== ...` on exactly the three `oneShot: true` branches, and nowhere else — `suppress` must not be able to block a looping state. Note `tone === "hot"` returns a **non**-one-shot `slump`, so a spent error-slump does not suppress the hot slump; they are the same animation for different reasons.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/state.ts src/features/pet/state.test.ts
git commit -m "feat: add the pet priority ladder as a pure state machine"
```

---

### Task 7: `activity` in the store, and its writers

Spec §10.2 needs state that does not exist: `runTool` is invisible to React, and `useAskAssistant` declares no `mutationKey`, so a second caller would read `isPending: false` while a request is in flight.

**Files:**
- Modify: `src/features/assistant/store.ts`
- Modify: `src/features/assistant/agent.ts`
- Modify: `src/features/assistant/tools.ts:412-432`
- Test: `src/features/assistant/store.test.ts` (create)

**Interfaces:**
- Consumes: `PetActivity` from Task 6.
- Produces: store field `activity: PetActivity` (default `"idle"`) and setter `setActivity(activity: PetActivity): void`, alongside the existing fields.

- [ ] **Step 1: Write the failing test**

Create `src/features/assistant/store.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { useAssistantStore } from "./store";

describe("activity", () => {
  beforeEach(() => {
    useAssistantStore.setState({ activity: "idle" });
  });

  // `getInitialState` rather than `getState`: the `beforeEach` above runs before this
  // test too, so asserting `getState().activity` here would only be asserting that the
  // reset worked — it would keep passing if the store's declared default were changed
  // to any value the reset also writes.
  it("defaults to idle", () => {
    expect(useAssistantStore.getInitialState().activity).toBe("idle");
  });

  it("accepts a new activity", () => {
    useAssistantStore.getState().setActivity("acting");
    expect(useAssistantStore.getState().activity).toBe("acting");
  });

  it("returns to idle", () => {
    useAssistantStore.getState().setActivity("error");
    useAssistantStore.getState().setActivity("idle");
    expect(useAssistantStore.getState().activity).toBe("idle");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test src/features/assistant/store.test.ts`
Expected: FAIL — `activity` is `undefined`.

- [ ] **Step 3: Add `activity` to the store**

In `src/features/assistant/store.ts`, import `PetActivity` from `../pet/state` (it is exported at `state.ts:3`), add `activity: PetActivity` **and** `setActivity: (activity: PetActivity) => void` to the store type, initialize `activity` to `"idle"` in the initial state, and add the setter:

```ts
setActivity: (activity) => set({ activity }),
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 5: Wire the writers**

In `src/features/assistant/tools.ts`, `runTool` is the single funnel every tool call passes through, and it already has the `try`/`catch` whose `catch` returns the `{ result: "error: …" }` that spec §10.2 calls "otherwise invisible". The writers go in that structure — but the *shape* below matters, not just the three calls:

```ts
  try {
    useAssistantStore.getState().setActivity("acting");
    if (tool.controlsComputer) {
      const description = tool.describe(args);
      if (isImportantAction(tool.name, args, description)) {
        const approved = await requestApproval(description);
        if (!approved) {
          useAssistantStore.getState().setActivity("thinking");
          return { result: "the user denied this action" };
        }
      }
      await setInteractive(false);
    }

    // `tool.run` is awaited into a named result rather than returned directly, so the
    // resting state lands *after* the tool finishes. Setting it before the call would
    // overwrite "acting" before the tool had executed, and the pet would never show
    // `working` at all — spec §10.2 row 1.
    const outcome = await tool.run(args);
    useAssistantStore.getState().setActivity("thinking");
    return outcome;
  } catch (error) {
    // Deliberate rather than inherited: this catch *returns* an error result instead of
    // throwing, so the agent loop carries on with another model round-trip. The pet
    // shows the error pose there anyway, because a tool that did not execute is the
    // honest reading of §10.2 row 1's "a tool is executing" — and it is self-healing,
    // since the next tool or the run's terminal write overwrites it. Bounded by design,
    // not stuck.
    useAssistantStore.getState().setActivity("error");
    const message = error instanceof Error ? error.message : String(error);
    return { result: `error: ${message}` };
  }
```

Three details are load-bearing and each is easy to get wrong:

- **`"acting"` goes at the top of the `try`**, before the `controlsComputer` branch and not inside it. Spec §10.2 row 1's condition is "a tool is executing", which includes read-only tools like `look_at_screen`; putting it inside the branch would make every read-only tool invisible to the pet.
- **`tool.run` must be awaited into a named `outcome`** rather than returned directly. The resting state has to be set *after* the tool finishes, and the existing `return await tool.run(args)` gives no line after it.
- **The denial path must restore `"thinking"` explicitly.** It returns without running anything, so leaving it alone strands the pet in `working` until the next tool runs — the run's terminal state lives in `agent.ts` and fires only at the end of the whole run.

`"thinking"` rather than `"idle"` for the resting state is deliberate: control returns to the agent loop, which is about to make another model request, and that round-trip is seconds long — idling here would pose the pet idle for the whole of it while the assistant is visibly working. `agent.ts` owns the terminal state (below), so a tool on the final round still ends at `"idle"`.

In `src/features/assistant/agent.ts`, `askAssistant` is the single funnel every run passes through, so it owns the terminal state. Set `"thinking"` once before the round loop, and derive the terminal value in the existing `finally` from a `failed` flag rather than assigning at each exit. The run has four `if (controller.signal.aborted) return "Stopped";` checks inside the loop, the same return in its `catch`'s abort branch, and the catch's `throw` for a network error: six terminal paths that one expression covers and per-site assignment would copy six times. (Deliberately no line numbers — this task's own edits shift every line below them, which is how an earlier draft of this prose put a wrong count into the shipped comment.):

```ts
let failed = false;
// ... and setActivity("thinking") before the round loop
  } catch (error) {
    failed = true;
    if (controller.signal.aborted) {
      return "Stopped";
    }
    throw error;
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
      // `controller.signal.aborted` covers all four in-loop "Stopped" returns and the
      // catch's abort-throw; `failed` adds the network throw. The guard matters because
      // the top of `askAssistant` aborts a superseded run, whose `finally` must not
      // overwrite the run that replaced it — and `stopActiveAgentRun` must NOT clear the
      // controller, or the guard would be false for the *stopped* run too and this write
      // would never happen at all.
      useAssistantStore
        .getState()
        .setActivity(controller.signal.aborted || failed ? "error" : "idle");
    }
  }
```

`controller.signal.aborted` is true for every one of those five aborted exits *and* for the abort-throw, while `failed` adds the network throw — so the expression covers all seven terminal paths, and normal completion falls through to `"idle"`.

**`stopActiveAgentRun` must not clear the controller, and as written today it does.** The function is `activeAbortController?.abort(); activeAbortController = null;` — and that second line silently defeats this whole derivation. The guard asks "am I still the current run?", and a *stop* is not a supersede: nulling the field makes the guard false for the very run that was stopped, so its `finally` skips the write entirely, `activity` is left at whatever the run last set (`"thinking"`, normally), and §10.2 row 5's "**or was stopped**" half never produces `"error"` at all. The pet then holds a working pose indefinitely until some later run happens to overwrite it — the same stuck-pose failure this plan calls out for the denial path two steps above. Delete the `activeAbortController = null;` line: the run's own `finally` already releases it, and a later `abort()` on an already-aborted controller is a no-op. Only the supersede path at the top of `askAssistant` needs the guard, because only there does a *different* controller take over. Keeping the assignment **inside** that guard is still load-bearing — without it a superseded run's `finally` would overwrite the state of the run that replaced it.

Spec §10.2 row 5 needs this. "The run errored **or was stopped**" is a single condition whose signal is this field, and the stop path has no other way to reach it — `stopComputerControl` (`store.ts:120-134`) writes only `bubble: "Stopped"`, and §10.2 forecloses reading that, calling bubble-sniffing "the wrong foundation".

- [ ] **Step 6: Verify the wiring by hand**

Run: `pnpm tauri dev`, press `Alt+Space`, ask something that triggers a computer-controlling tool.
Expected: no crash, and the app behaves exactly as before — this task changes no visible behavior. The `activity` value is consumed in Task 8.

- [ ] **Step 7: Commit**

```bash
git add src/features/assistant/store.ts src/features/assistant/store.test.ts src/features/assistant/agent.ts src/features/assistant/tools.ts
git commit -m "feat: track assistant activity in the store for the pet to read"
```

---

### Task 8: The pet renders and idles

First visible milestone (spec §11 phase 1): a pet at a fixed point in the stage window, idling.

**Files:**
- Create: `src/features/pet/PetSprite.tsx`
- Create: `src/features/pet/Pet.tsx`
- Create: `src/features/pet/useReducedMotion.ts`
- Modify: `src/globals.css`
- Modify: `src/features/assistant/Assistant.tsx`
- Test: `src/features/pet/manifest.test.ts` (extended — the v1 / no-gaze fallback case)

**Interfaces:**
- Consumes: `parsePetManifest`, `animationAt`, `IDLE_FALLBACK` (Task 1); `petStylesheet`, `animationClassName`, `PET_SCALE` (Task 2); `resolveLocomotion` (Task 5); `resolvePetAnimation` (Task 6); `aggregateTone` (Task 4); the bundled asset (Task 3); `activity` (Task 7).
- Produces:
  - `PetSprite({ pet, animation, flip, onAnimationEnd }: { pet: PetManifest; animation: string; flip: boolean; onAnimationEnd?: () => void })` — falls back to `IDLE_FALLBACK` when the pet does not declare `animation`
  - `usePetStylesheet(pet, spritesheetUrl): void` — injects the generated CSS into the document once
  - `usePrefersReducedMotion(): boolean` — from `src/features/pet/useReducedMotion.ts`; the pet's own reduced-motion read, since the global kill rule is a scoped exception for this element (spec §10.5)
  - `Pet()` — the rig: sprite + panel

**Testing note:** this is the first task with a component, and the repo's `vitest.config.ts` is `environment: "node"` with `include: ["src/**/*.test.ts"]` and no component-testing stack installed. Rather than add `jsdom` and Testing Library for one element, the logic is tested where it is pure: the animation fallback rule is `animationAt`'s (Task 1), and travel and facing are `resolveLocomotion`'s (Task 5). The one case this task owns — the fallback *at the boundary* a v1 pet hits — is Step 1's single case, added to `manifest.test.ts` rather than to a new stack. What is left is presentation (the `x/10` percent mapping, the panel's side flip) and stays a manual check; Task 10 makes the same call for the panel's conditional.

- [ ] **Step 1: Pin the v1 fallback at the loader boundary**

This is a **characterisation test, not a TDD cycle**. Task 1 already built `animationAt` and `IDLE_FALLBACK`, so this case passes the moment it is written and there is no RED to observe. Do not manufacture one, and do not read its passing as a failure of this step — its job is to stop phases 4–6 from assuming `gaze` exists. Run it and confirm PASS.

Add this case to `src/features/pet/manifest.test.ts`, using a v1 pet literal that declares no `rows`, matching the `music-player-buddy/` shape (Review Focus 5):

```ts
const v1 = {
  id: "v1-pet", displayName: "V1", spritesheet: "spritesheet.webp",
  frameWidth: 192, frameHeight: 208, columns: 8,
  animations: { idle: { row: 0, frames: 6, loopMs: 5500 } },
};

it("a v1 pet has no gaze and resolves to its idle fallback", () => {
  const pet = parsePetManifest(v1);
  expect(animationAt(pet, "gaze")).toBeNull();
  expect(animationAt(pet, IDLE_FALLBACK)).not.toBeNull();
});
```

Run: `pnpm test`
Expected: PASS — the loader already supports this; the test pins it so nothing in phases 1–3 can start assuming gaze exists.

- [ ] **Step 2: Add the reduced-motion carve-out to `src/globals.css`**

Replace the existing block (spec §10.5). Transitions stay disabled everywhere; only the pet's animation is carved out, and it slows down instead of stopping:

```css
@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
  }
  *:not(.pet-sprite) {
    animation: none !important;
  }
  :root {
    --pet-slowdown: 2;
  }
}
```

- [ ] **Step 3: Implement `src/features/pet/PetSprite.tsx`**

```tsx
import { useEffect } from "react";
import { animationClassName, petStylesheet } from "./keyframes";
import { IDLE_FALLBACK, animationAt, type PetManifest } from "./manifest";

export function usePetStylesheet(pet: PetManifest, spritesheetUrl: string): void {
  useEffect(() => {
    const tag = document.createElement("style");
    tag.dataset.pet = pet.id;
    tag.textContent = petStylesheet(pet, spritesheetUrl);
    document.head.append(tag);
    return () => tag.remove();
  }, [pet, spritesheetUrl]);
}

export function PetSprite({
  pet, animation, flip, onAnimationEnd,
}: {
  pet: PetManifest;
  animation: string;
  flip: boolean;
  onAnimationEnd?: () => void;
}) {
  // A pet that does not declare the chosen animation idles instead of sitting frozen on a
  // static frame. The fallback is not about avoiding a blank box — an undeclared id yields a
  // class with no rule, so the element falls back to `background-position`'s initial value,
  // cell (row 0, column 0), which is a perfectly valid frame — but about keeping the pet
  // *looping*: without it the pet holds that one cell instead of breathing. `animationAt` is
  // the boundary, and the fallback is *guaranteed* to resolve rather than merely likely to:
  // `petManifestSchema` rejects a pet that does not declare `idle` (Task 1), so `IDLE_FALLBACK`
  // is never itself a miss. Without that schema check this line would hand
  // `animationClassName` a name the stylesheet has no rule for — exactly the frozen-cell case
  // above, and it would resolve silently.
  const resolved = animationAt(pet, animation) ? animation : IDLE_FALLBACK;

  return (
    <div
      aria-hidden="true"
      className={`pet-sprite ${animationClassName(resolved)}`}
      style={{ transform: flip ? "scaleX(-1)" : undefined }}
      // Only finite animations fire this, so an `infinite` loop never reports itself
      // finished. Finiteness is not the same as being an entrance, though: the
      // hot-machine slump is finite too (§10.4) and is a steady state, so the caller
      // — not this element — decides which names count.
      onAnimationEnd={onAnimationEnd}
    />
  );
}
```

- [ ] **Step 4: Create `src/features/pet/useReducedMotion.ts`**

Spec §10.5 requires that reduced-motion users get a pet that does not roam. CSS cannot express that on its own — the global rule kills the `transition`, which would make the walk *teleport* rather than stop — so the mode is forced to `docked` in JS.

```tsx
import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia(QUERY).matches);

  useEffect(() => {
    const query = window.matchMedia(QUERY);
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return reduced;
}
```

- [ ] **Step 5: Implement `src/features/pet/Pet.tsx`**

Reads stats and the store, resolves locomotion and the animation, renders the sprite inside a positioned rig. The rig's position reuses the existing `--x`/`--y` custom-property convention from `SpeechBubble` (`x/10` percent), with both values wrapped in `clamp()` so the pet stays wholly on screen at the grid's edges. That clamp is a correctness requirement, not a refinement — `clampPoint` admits 0, and a feet-anchored pet at the top edge is entirely invisible; the snippet's comment carries the full argument and the two rejected alternatives for the anchor itself. `previous` and `previousTone` are refs so the resolvers can diff against the last committed frame, and `spent` is the one-shot name reported by `animationend`.

Two details the signature does not reveal: the refs are written in an **effect**, not during render (writing a ref during render is wrong under React 19's double-invoke), and the `cursorVisible` early return sits **after** every hook so hook order stays stable when the pet is hidden.

```tsx
import { useEffect, useRef, useState } from "react";
import petJson from "../../assets/pets/mimo/pet.json";
import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp";
import type { GridPoint } from "../../lib/schemas";
import { useAssistantStore } from "../assistant/store";
import { useCursorPosition } from "../assistant/useAssistant";
import { aggregateTone, type Tone } from "../hud/tone";
import { useSystemStats } from "../hud/useSystemStats";
import { PetSprite, usePetStylesheet } from "./PetSprite";
import { PET_SCALE } from "./keyframes";
import { resolveLocomotion } from "./locomotion";
import { parsePetManifest } from "./manifest";
import { resolvePetAnimation } from "./state";
import { usePrefersReducedMotion } from "./useReducedMotion";

const pet = parsePetManifest(petJson);

// The rig's clamp below needs the pet's rendered box in CSS pixels, not its grid position:
// 144 × 156 for the bundled sheet at `PET_SCALE` 0.75.
const PET_WIDTH = pet.frameWidth * PET_SCALE;
const PET_HEIGHT = pet.frameHeight * PET_SCALE;

export function Pet() {
  usePetStylesheet(pet, spritesheetUrl);

  const { data: stats } = useSystemStats();
  const cursorMode = useAssistantStore((s) => s.cursorMode);
  const cursorVisible = useAssistantStore((s) => s.cursorVisible);
  const pointer = useAssistantStore((s) => s.pointer);
  const activity = useAssistantStore((s) => s.activity);
  const pending = useAssistantStore((s) => s.pending);
  const talking = useAssistantStore((s) => s.talking);

  const reducedMotion = usePrefersReducedMotion();
  const mode = reducedMotion ? "docked" : cursorMode;

  const { data: liveCursor } = useCursorPosition(cursorVisible && mode === "following");

  const previous = useRef<GridPoint | null>(null);
  const previousTone = useRef<Tone | null>(null);
  const [spent, setSpent] = useState<string | null>(null);

  const { target, travelling, facesLeft } = resolveLocomotion({
    mode,
    pointer,
    // `?? null` adapts a real type mismatch rather than papering over one: `useCursorPosition`
    // hands back `GridPoint | undefined` (a TanStack query's absence type), while Task 5's
    // reviewed `Locomotion` input declares `GridPoint | null`. Both mean "no cursor data".
    // Adapting here keeps Task 5's signature untouched; the underlying mismatch is noted for
    // the final review, since every future call site will need the same token.
    liveCursor: liveCursor ?? null,
    previous: previous.current,
  });

  const tone = aggregateTone(stats);
  const choice = resolvePetAnimation({
    activity,
    hasPending: pending !== null,
    talking,
    tone,
    previousTone: previousTone.current,
    travelling,
    suppress: spent,
  });

  useEffect(() => {
    previous.current = target;
    previousTone.current = tone;
  }, [target.x, target.y, tone]);

  // `spent` holds a one-shot that has already played, and it clears when that
  // one-shot's *trigger* falls — NOT when the ladder falls through, because the
  // ladder falls through precisely *because* of the suppression. Clearing on the
  // fall-through restarts the animation and replays the one-shot for as long as
  // the trigger holds: greet would re-run about three times across `talking`'s
  // 3000ms instead of once, and a persistent `activity === "error"` would stutter
  // slump every 2440ms — the exact failure `suppress` exists to prevent (spec §10.3).
  // Returning `prev` unchanged while the trigger is still live is also what stops
  // this effect from re-running itself.
  useEffect(() => {
    setSpent((prev) => {
      if (prev === "greet" && talking) return prev;
      if (prev === "slump" && activity === "error") return prev;
      if (prev === "alert" && tone === "warn") return prev;
      return null;
    });
  }, [talking, activity, tone]);

  if (!cursorVisible) return null;

  // Spec §8.3's two flip rules compose only for a sheet whose directional rows share a
  // facing. This sheet's do not — it is drawn largely facing left — so `resolveSprite` fixes
  // the row per animation and lets `facesLeft` drive the mirror alone, inverted. Swapping the
  // row *and* mirroring cancelled, and the pet moonwalked rightward. That function's doc
  // comment carries the measurements and the one row the convention does not fit.
  const sprite = resolveSprite(choice.name, facesLeft);

  return (
    // The rig anchors its **bottom-centre** on the coordinate, not its top-left. This is not
    // cosmetic: the pet's box is `frameHeight × PET_SCALE` — 156px for the bundled sheet —
    // and `HOME_POINT.y` is 950, so a top-left anchor at `top: 95%` drops `0.95·H + 156 − H`
    // below the window's bottom edge: 114px of a 156px pet at this machine's ~832px-tall
    // viewport, and more than half the pet on any viewport shorter than 1560px (the overflow is
    // 156 − 0.05·H, so it falls to zero only at 3120px). Only the head shows, at rest, because
    // `fit_to_primary_monitor` sizes the window to the monitor. A 40px-tall indicator got away
    // with the same anchor; a 156px pet does not.
    // Rejected alternatives, recorded so they are not re-proposed: raising `HOME_POINT.y`
    // fixes the home case alone and leaves the pet clipped whenever the pointer itself is
    // low, in both `follow` and `point_at`; `-translate-y-1/2` (centre anchor) still clips
    // 36px at home and additionally covers the very thing being pointed at, which is the
    // opposite of an indicator's job. Anchoring the feet puts the pet's body *above* the
    // coordinate, so the target stays visible beneath it in every mode.
    // The two-axis pair matters too: `-translate-x-1/2` centres the pet horizontally, so
    // home is centred rather than offset 72px right by the sprite's own width.
    // The flip is unaffected — it lives on `PetSprite`'s own `scaleX(-1)`, not here — and
    // Task 10's panel wrapper is positioned against this rig's box, so it rides along.
    <div
      className="pointer-events-none fixed top-(--y) left-(--x) -translate-x-1/2 -translate-y-full transition-[top,left] ease-out duration-500"
      // The clamp is what makes "the pet is the pointer" survive the screen's edges, and it
      // is not optional. `clampPoint` holds the coordinate inside 0-1000, but **0 is a legal
      // coordinate**, and a feet-anchored pet at `top: 0` sits *entirely* above the window
      // — while the pointer spends real time at the top edge, on every menu bar and browser
      // tab. `x: 0` and `x: 1000` are the same problem sideways: a bottom-centre anchor
      // hangs half the pet off the left or right. Clamping the anchor against the pet's own
      // box turns "usually on screen" into "wholly on screen in every mode", and it does so
      // without touching `resolveLocomotion`, whose output stays a clean grid coordinate.
      // `clamp()` resolves rather than failing even if min exceeds max on a window narrower
      // than the pet, so there is no invalid-value branch to handle.
      style={{
        "--x": `clamp(${PET_WIDTH / 2}px, ${target.x / 10}%, calc(100% - ${PET_WIDTH / 2}px))`,
        "--y": `clamp(${PET_HEIGHT}px, ${target.y / 10}%, 100%)`,
      } as React.CSSProperties}
    >
      <PetSprite
        pet={pet}
        animation={sprite.name}
        flip={sprite.flip}
        // Report only a spent *one-shot*. `slump` is finite on both of its branches,
        // but the hot-machine branch is a steady state (§10.4), so reporting it would
        // set `spent` to "slump" while `choice.oneShot` stays false — the clearing
        // effect above never re-runs, and the stale suppress then swallows the next
        // error's slump entrance until some other one-shot happens to play.
        onAnimationEnd={() => {
          if (choice.oneShot) setSpent(choice.name);
        }}
      />
    </div>
  );
}
```

**The flip pairing shipped wrong, and this step's snippet was the defect.** The version of `const name = …` above the fix read `facesLeft ? "runRight" : "runLeft"`, paired with `flip={facesLeft}` — spec §8.3 rules 1 and 2 applied together. Those two rules compose only on a sheet whose directional rows *share* a facing, which is the convention they were inherited from (§5.1's notes: their sheet is built so a flipped row reads backwards, so swapping the row compensates for the mirror). The bundled sheet is not built that way. Measured from the alpha silhouette — head band versus feet band as a fraction of a 192px cell — `runRight` leans +0.077 right across 8/8 frames and `runLeft` leans −0.081 across 0/8, so each row faces the direction it is named for and the two rules cancel. Both directions rendered a left-facing pet: **it moonwalked whenever it ran right.** Four reviews and a green suite missed it, because the pairing lived in JSX that a node-environment suite cannot reach; the fix moves it into `resolveSprite` in `state.ts`, where `state.test.ts` now pins it and a mutation probe confirms the assertion fails on the old expression.

**That first fix was half-wrong, and reviewing it caught the other half.** It anchored the mirror on `runRight` (`flip = facesLeft`), which repaired the run and left the sheet's six **pose** rows — idle, greet, slump, waiting, working, thinking, all drawn facing left — inverted in both directions: the same moonwalk on a higher ladder rung, reachable by an ordinary gesture. The sheet's own majority facing is *left*, measured over the frames the manifest declares: head band (5-35% of the cell) minus feet band (72-98%), as a fraction of the 192px cell, reads −0.040 idle, −0.139 `runLeft`, −0.032 greet, −0.040 slump, −0.045 waiting, −0.042 working, −0.046 thinking against **+0.125** on `runRight`, and the art's backpack, measured independently, agrees in sign on every row. So the anchor is the poses, not the run: the row is `runLeft` and the mirror is `flip = !facesLeft`. **Seven of the eight rows in use come out right, and it costs no art** — which is the third option the first fix's author missed while enumerating "new art or a manifest field" and ruling the defect deferred.

**One row needs a redraw whichever way the sheet goes, and that is the art decision that remains.** The convention does not fit `alert`, which disagrees with itself in the art: frame 0 reads left-facing and frames 1-4 right-facing (+0.116, then −0.088 to −0.107, by the pack measure). The lean measure is unusable on this row because the vertical bob moves the body across the fixed bands (its frame 2 has 3402px in the head band and 0 in the feet band; frame 4 the reverse). `gaze` is a head-and-torso turn rather than a directional pose and is unreachable today (`loopMs: 0` takes the static branch), so it is out of scope. For a replacement sheet the choice is between (a) every row facing left — what the convention is now anchored to, and the smallest change — and (b) natively directional rows with no mirror, which needs the manifest to declare each animation's native facing rather than deriving it, and is the shape that survives a mixed sheet. Recorded on the carry-forward as a phase-4+ change.

Then render it in `src/features/assistant/Assistant.tsx`:

```tsx
<Pet />
```

while leaving `PointerCursor` in place for now, so the pet and the cursor are both visible during this task. `PointerCursor` is removed in the next task.

- [ ] **Step 6: Run the tests and the app**

Run: `pnpm test`
Expected: PASS.

Run: `pnpm tauri dev`
Expected: a pet sitting at `HOME_POINT` (bottom-centre), **wholly inside the window — the entire pet, feet to head, not just its head above the bottom edge**, cycling through its idle row — visibly breathing/looping, not a frozen frame. The clipping half of that is the check that the rig's `-translate-x-1/2 -translate-y-full` is present: without it the pet is 73% below the window bottom at rest, which is easy to mistake for "the pet is small" rather than "the pet is cut off". Then press `⌃⌥F` (follow) and confirm the pet tracks the mouse and **faces the way it is going** — moving left, its legs must run leftward, not rightward, and its body must lead with the left side. This is the pairing most likely to look wrong while still animating: the sprite is mirrored by the container and the row is the opposite direction's, so the two only cancel out if both are applied. If the pet appears to moonwalk — gliding left while its legs run right — they are inverted. Confirm it also mirrors while idling and greeting, so every pose faces the travel direction. While following, also drive the pointer to all four edges of the screen and confirm the pet stays **wholly** visible at each. The bottom edge is the case a raised `HOME_POINT.y` would have left broken; the top edge is the case the feet anchor creates, since a pet anchored by its feet at `top: 0` is entirely above the window. If the pet vanishes or is cut off at any edge, the `clamp()` on `--x`/`--y` is missing or its min/max are wrong — the pet spends real time at the top edge during ordinary mousing, so this is not an exotic case.

Then, with the pointer parked on the menu bar, ask a **second, different** question: not "is the pet visible" — it is — but **"does it still read as pointing at the menu bar?"** The clamp holds the pet wholly on screen by *refusing* to follow the coordinate further, so in the top 156px band the pet's feet sit at a fixed 156px and the target ends up *above* its head, the reverse of the usual arrangement; the same happens in the outer 72px on each side. `travelling` is still computed from the unclamped grid target, so while pinned there the pet runs on the spot. Both are the accepted cost of never losing the indicator, and deliberately not fixed — but "wholly on screen" and "still pointing at the right thing" are separate questions, and the clamp comment's claim that the body stays above the coordinate is not true inside those bands. Judge whether the pet reads as *indicating* in the clamp bands; if it reads as broken rather than as "pressed against the edge", that is a design finding for the final review, not a bug in this task.

Then press `⌃⌥T` (talk test) and watch a full cycle. Expected: `greet` plays twice through and then the pet **settles back into idle** and keeps looping. It must **not** freeze on the last greet frame — that is the `suppress` wiring, and it is the single most likely thing to be wrong here.

Then check spec §10.2's pose table, which becomes visible for the first time in this task — Task 7 created the `activity` writers but rendered nothing, so nothing before now could show them and nothing after now revisits them:

- **`thinking`** (row 8): press `Alt+Space` and ask anything. While the request is in flight the pet shows the thinking pose, not idle.
- **`working`** (row 7): ask something that makes the assistant use a computer-controlling tool (e.g. "look at my screen"). The pet switches to the working pose **while the tool executes** and returns to thinking afterwards. If it skips straight to thinking, the `outcome` restructuring in Task 7 was not done and the pet never shows `working` at all.
- **`waiting`** (row 6): trigger an important action so the confirmation dialog appears. The pet waits rather than idling.
- **`error`** (row 5) **via the stop path**: while a computer-controlling action is running, press `⌃⌥S`. The pet must show the error pose rather than sitting in `working`. This is the check that §10.2 row 5's second half works — "the run errored **or was stopped**" — and the stop path has no other signal, since `stopComputerControl` writes only a bubble.

The two mood poses need an actually-warm machine rather than a keypress, so check them only if this one is hot: `slump` (row 5, the hot steady state) should play its two iterations and then **hold its deepest slumped pose** — and a hot machine should `alert` once on first sight and then not re-alert while it stays hot.

That hold is the one place where a *finished* animation's behaviour is visible, so state the expectation precisely rather than as "it stops": the pet must hold its **deepest** slumped frame — head bowed, body low — for as long as the machine stays hot. Two independent things produce the same failure, so check both:

- **The class rule rests nowhere.** An `animation` shorthand resets `animation-fill-mode` to `none`, and with `none` a finished animation reverts the element to `background-position`'s *cascaded* value. If `slump`'s class rule sets no `background-position`, that value is the initial `0% 0%` — cell (row 0, column 0), the `idle` row's first frame. So the pet **stands up** and freezes: a valid frame, not a blank box, and it never restarts because the class never changes while the tone holds. Adding `animation-fill-mode: forwards` does **not** repair this on its own — with no explicit 100% keyframe the UA synthesizes `to` from that same cascaded value, so the hold becomes a behaviourally inert no-op. The fix is the static `background-position` on the rule, set to the animation's last frame (Task 2).
- **The row does not end on the slump.** Row 5 is a slump-*and-recover* arc, so if `slump` declares all eight frames the hold is frame 7 — upright again — and the pet plays the full arc and then freezes **sitting up**. Same visible symptom, different cause; the fix is the manifest's `frames: 5` (Task 3).

An earlier draft of this step asserted the pet "holds its final pose" without naming *which* pose, and diagnosed the failure as a missing `forwards`. Those two ambiguities are what hid this defect through three fix rounds — hence asking specifically for the **deepest** slumped pose and naming both causes.

**One caveat over every pose check on this page: none of this mechanism has ever run in WebKit.** Tauri 2 uses the platform's own webview — WKWebView on macOS, which is where these checks are being read — while every measurement behind the fix (the inert `forwards`, the resting frame, the pose not changing at the end) was taken in a headless Blink engine. The Web Animations model says the behaviour is engine-independent, and that is a genuine argument, but it is not a run. So these steps are the *first* execution of the mechanism on the engine that actually ships: if a finished animation stands the pet up, look here before suspecting Task 2 regressed.

**While you are looking at the slump, judge its pace — that is the one thing here no reasoning can settle.** `frames` was trimmed from 8 to 5 to move the hold onto the deepest slump, and `loopMs` was deliberately left at 1220ms rather than scaled with it, so the descent now runs at 244ms/frame where the artist drew 152.5ms/frame. The hold still arrives at the same instant either way — the animation runs 2 × 1220ms before it, exactly as the untrimmed eight-frame version did — so what changed is the pace *within* the gesture, not its length: five poses at 244ms each instead of eight at 152.5ms. Scaling `loopMs` to 762 restores the artist's per-frame timing (762 rather than 762.5, because `loopMs` is `z.number().int()`). Neither is wrong, and it is an eye judgement about whether the slump reads as languid or as sluggish — but it is a *changed* pace, so it should not pass unremarked. If it reads wrong, it is one number in `pet.json`.

Finally, verify reduced motion: System Settings → Accessibility → Display → **Reduce motion** on. Expected: the pet keeps idling (it is the one element carved out of the global kill rule) but **stays at home** — `⌃⌥F` and `⌃⌥P` no longer move it. Turn it back off.

**If the pet shows a blank box**, the sheet failed to load — check `background-image` in the injected `<style>` tag and that the `.webp` is in the bundle. **If it shows one static frame**, the `step-end`/selector contract in Task 2 is wrong. **If it freezes entirely with Reduce Motion on**, the `*:not(.pet-sprite)` carve-out in `globals.css` did not apply.

- [ ] **Step 7: Commit**

```bash
git add src/features/pet/PetSprite.tsx src/features/pet/Pet.tsx src/features/pet/useReducedMotion.ts src/globals.css src/features/assistant/Assistant.tsx src/features/pet/manifest.test.ts
git commit -m "feat: render the sprite pet and idle it in the stage"
```

---

### Task 9: The pet becomes the pointer

Spec §11 phase 2 — this deletes `PointerCursor` and makes the pet the thing the existing hotkeys move. `point_at` starts moving a pet instead of a triangle, for free, because it drives the same `cursorMode` path.

**Files:**
- Modify: `src/features/assistant/Assistant.tsx`
- Delete: `src/features/assistant/PointerCursor.tsx`

**Interfaces:**
- Consumes: `Pet` from Task 8.
- Produces: nothing new — `CursorMode`, `HOME_POINT`, and the hotkeys (`⌃⌥P`, `⌃⌥F`, `⌃⌥D`) are unchanged, and `cursorVisible` still gates visibility.

`Pet.tsx` already returns `null` when `cursorVisible` is false (Task 8, Step 5), so `⌃⌥H` keeps meaning "hide the pointer" without further work. This task is the deletion plus the verification that nothing else was riding on the triangle.

- [ ] **Step 1: Remove `PointerCursor`**

Delete `src/features/assistant/PointerCursor.tsx`, then remove both of its uses in `Assistant.tsx` (`:4` the import, `:13` the element).

There is a **third** reference, and it is not a consumer: `src/features/pet/Pet.tsx:106-107` says the rig's bottom-centre anchor is fine because *"`PointerCursor` got away with the same anchor only by being 40px tall."* The size fact is correct (`size-10` is 40px) and the contrast is the point, but once this step lands the comment names a module that no longer exists in the tree. Reword it to keep the fact and drop the dead reference — the size contrast is what carries the argument, not the file name — e.g. *"a 40px-tall indicator got away with the same anchor; a 156px pet does not."* Do not delete the comment: the anchor rationale is load-bearing and was reconstructed across three fix rounds.

An earlier draft of this step named two references and left the third to be discovered by grep; it was found that way, and the commit had to widen its `git add` accordingly.

- [ ] **Step 2: Verify every hotkey still has its meaning**

Run: `pnpm test` — Expected: PASS.
Run: `pnpm tauri dev`, then:
- `⌃⌥P` (point here) → pet walks to the pointer and stays. This is the `point_at` path.
- `⌃⌥F` (follow) → pet tracks the mouse. This is also the last chance to judge **follow latency**, because the comparison point is being deleted in this very step: `PointerCursor` used `duration-100` while following and `duration-500` otherwise, and the pet's rig carries a flat `duration-500` for every mode. With a ~60ms cursor poll restarting a 500ms ease-out each time, the pet converges only part-way between polls and visibly trails the pointer — a float, not a lag that settles. If it reads as sluggish, mirror `PointerCursor`'s speed class on the rig (`mode === "following" ? "duration-100" : "duration-500"`) and record it; the calibration is otherwise lost with the file.
- `⌃⌥D` (go home) → pet returns to bottom-centre.
- `⌃⌥H` (toggle cursor) → pet disappears and reappears.
- `Alt+Space` → assistant bar opens; the pet keeps animating.

Expected: all five behave as they did with the triangle, but with a walking pet.

These five are the **pointer-dependent** shortcuts — the ones whose meaning rides on the thing this task deletes. The app registers seven (verified against `src-tauri/src/lib.rs:21-30`, not against a remembered list), and the other two are deliberately not re-checked here: `⌃⌥T` (talk test → the greet one-shot) and `⌃⌥S` (stop actions → the run's `error` pose) are already covered by Task 8's pose-table step, and neither reads `cursorMode` or the pointer, so deleting the triangle cannot regress them. The scope is stated rather than left implicit because an earlier draft of Task 11's Step 4 named four of the seven and had to be corrected — the word "all" is a claim a reviewer will test.

- [ ] **Step 3: Commit**

```bash
git add src/features/assistant/Assistant.tsx
git rm src/features/assistant/PointerCursor.tsx
git commit -m "feat: the pet replaces the pointer cursor"
```

---

### Task 10: The panel rides the pet

Spec §11 phase 3. The stats panel is reparented into the pet's container and hidden while the pet is following or pinned, since a panel glued to the cursor would cover the thing the user is pointing at.

**Files:**
- Modify: `src/features/pet/Pet.tsx`
- Modify: `src/features/hud/Hud.tsx`
- Test: none added — `vitest.config.ts` is `environment: "node"` with `include: ["src/**/*.test.ts"]` and the repo has no component-testing stack, so a React conditional cannot be exercised without adding `jsdom` plus Testing Library for two comparisons. Task 8's testing note makes the same call for the same reason. `Hud.tsx`'s change here is a deletion (the drag affordance); `panelVisible` and `panelOnLeft` are asserted by hand in Step 4.

**Interfaces:**
- Consumes: `Hud` from `src/features/hud/Hud.tsx`.
- Produces: panel placement inside the pet's rig; `Hud` loses its drag affordance.

- [ ] **Step 1: Drop the window-drag affordance from `Hud.tsx`**

Remove `startDragging`, the `onMouseDown` handler, the `getCurrentWindow` import, and the `cursor-grab active:cursor-grabbing` classes. This is required by spec §8.1: in a fullscreen stage, `startDragging()` would drag the coordinate origin out from under the pet.

- [ ] **Step 2: Render the panel inside the rig, conditionally**

In `src/features/pet/Pet.tsx`, add the panel beside the sprite. Use the **effective** `mode` from Task 8, not `cursorMode` — otherwise a reduced-motion user, who is pinned to `docked`, would lose the panel entirely:

```tsx
const panelVisible = mode === "docked";
```

and inside the positioned rig, after `<PetSprite ... />`:

```tsx
{panelVisible ? (
  <div className="absolute top-1/2 left-full ml-3 w-[240px] -translate-y-1/2">
    <Hud />
  </div>
) : null}
```

`Hud`'s root is `flex size-full`, so it needs a concrete width from this wrapper.

- [ ] **Step 3: Flip the panel side near the right edge**

So the panel never runs offscreen, add to the rig's wrapper:

```tsx
const panelOnLeft = target.x > 600;
```

and use `` `${panelOnLeft ? "right-full mr-3" : "left-full ml-3"}` `` in place of the fixed side classes.

`600` is calibrated rather than arbitrary, but **not against `tauri.conf.json`'s 1440×900** — that figure is overridden at startup: `lib.rs` calls `fit_to_primary_monitor(&assistant)`, which sets the window to the whole primary monitor, so the declared size is a pre-fit placeholder. The real basis is the pixel width at which a bottom-centre-anchored pet's box plus a panel stops fitting on the pet's right: the rig's right edge sits 72px past the anchor and the panel needs another `w-[240px]` plus `ml-3`'s 12px, so the panel's right edge is `0.6W + 324px`, and it fits while `W ≥ 810px`. That is the **right** branch's condition, and it covers both: the mirrored branch is looser, since with the panel on the left its edge is `0.601W − 324px`, fitting from `W ≥ 540px`. A sweep over `W ∈ [200, 4000] × grid x ∈ [601, 1000]` finds no case where flipping is worse than not flipping.

**The width is the primary monitor's, and the window is not resizable.** An earlier draft of this step said "the window is resizable, so a user who shrinks it far enough reintroduces an overrun near the right edge." That is false: `tauri.conf.json` marks the assistant window `"resizable": false` and nothing calls `set_resizable`, so `W` is whatever `fit_to_primary_monitor` reads at launch. The overrun needs `W < 810` — 0px at 810, 16.8px at 768, 44px at 700 — and no ordinary primary display is that narrow, so the parked risk is unreachable rather than live. It stays parked as a note that this is a heuristic tuned to a typical monitor, not as an open bug.

**The flip cannot fire in this phase, and the check that would have exercised it cannot be performed.** `panelVisible` is `mode === "docked"`, and `resolveLocomotion` returns `home` for every mode that is not pinned-with-pointer or following-with-reading — it never consults the pointer on the docked path. `HOME_POINT.x` is 500, so `target.x > 600` is false in every state where the panel is on screen: **the guard is presently dead code and the panel always sits on the pet's right.** The one reachable consequence is a `⌃⌥D` return from the far right, where `target` jumps home while the rig is still mid-transition, mounting the panel to the right of a pet that is briefly still near the edge. The overrun clears after a fixed 180px of travel — the anchor clamps at `calc(100% - 72px)` and the panel's right edge is that plus 12px plus 240px, so at the clamp it sits exactly 180px past the window, at every width — which at 500ms is ~139ms on a 1440-wide display and ~101ms on a 1920-wide one, and shorter than either because the transition eases out. Self-correcting, and a judgement call for a human rather than a number to trust. Phase 5's wander is where this line comes alive, and it will need the side keyed off the pet's **rendered** position rather than `target`, which is the *destination*: during a leftward wander leg from the right side, the panel would be placed by the arrival point while the pet is still crossing. Recorded on the carry-forward rather than fixed here.

- [ ] **Step 4: Verify by hand**

Run: `pnpm test` — Expected: PASS.
Run: `pnpm tauri dev`, then:
- Default (`docked`): the panel sits beside the pet at bottom-centre and shows live cpu / mem / temp.
- `⌃⌥F` or `⌃⌥P`: the panel disappears and only the pet travels.
- `⌃⌥D`: the panel reappears with the pet at home.
- **The flip cannot be exercised in this phase — do not report its absence as a bug.** The panel is visible only in `docked`, where the pet is always at `HOME_POINT` (`x = 500`), so `panelOnLeft` is never true; and `⌃⌥P` sets `pinned`, which *hides* the panel rather than flipping it. The nearest reachable thing is `⌃⌥D` pressed from the far right: expect the panel to appear on the pet's right while the pet is still travelling home, running ~180px past the window and settling once the pet has come that far in from the edge — ~100–150ms depending on the display's width, and shorter than a linear estimate because the transition eases out. Judge whether it reads as a glitch or as motion. Judge whether that brief misplacement is acceptable — phase 5's wander is where the flip becomes real.
- Confirm the memory `Metric` is not cramped: the panel is now 240px where the retired overlay HUD was 340px, leaving ~100px for the metric column after the Gauge and `gap-4`. Check that the `GB` figure is not touching the panel's right edge (an estimate from font metrics, not a measurement).
- Confirm the numbers still update once a second, and that clicking anywhere still reaches the app underneath — the pet must not have made the window interactive (spec §9).

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/Pet.tsx src/features/hud/Hud.tsx
git commit -m "feat: the stats panel rides along with the pet"
```

---

### Task 11: Retire the `overlay` window

Spec §8.1. Two HUD surfaces can disagree, and the small always-on-top panel sits in the corner the pet is meant to roam through. This is the last task because it is the only one that can break the app's startup.

**Files:**
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src-tauri/src/lib.rs`
- Modify: `src-tauri/capabilities/default.json`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: nothing.
- Produces: a single-window app. `ASSISTANT_LABEL` remains the only window label.

- [ ] **Step 1: Remove the window from config and capability**

In `src-tauri/tauri.conf.json`, delete the entire `overlay` window object from `app.windows` (the 340×156 entry at `32,32` — it is the first entry in the array).
In `src-tauri/capabilities/default.json`, change `"windows": ["overlay", "assistant"]` to `"windows": ["assistant"]`, **and change the `description` on line 4** from `"Capability for the overlay window"` to `"Capability for the assistant window"`. Left alone it becomes a false statement, in the one file whose entire purpose is naming which windows a capability applies to.

Leave the permission list alone, `core:window:allow-start-dragging` included. It does become unused once Task 10 drops `Hud.tsx`'s drag affordance — verified: the only `startDragging` call sites are `Hud.tsx:17,19` and there is no `data-tauri-drag-region` anywhere in `src/` — but removing it is not this task's change and would arrive in review as unrequested scope. Noted for the final review instead.

- [ ] **Step 2: Remove it from Rust**

In `src-tauri/src/lib.rs`:
- Delete `const OVERLAY_LABEL: &str = "overlay";`
- Delete the `hud` lookup (`get_webview_window(OVERLAY_LABEL).expect(...)`)
- Delete `overlay::apply(&hud);`
- Change `let windows = vec![hud, assistant];` to `let windows = vec![assistant];`

Leave the 2-second z-order refresher in place — it still has the assistant window to refresh.

- [ ] **Step 3: Collapse the label branch in `App.tsx`**

There is now only one window, so the branch is dead:

```tsx
import { Assistant } from "./features/assistant/Assistant";

function App() {
  return (
    <main className="h-full">
      <Assistant />
    </main>
  );
}

export default App;
```

Remove the now-unused `getCurrentWindow` and `ASSISTANT_LABEL` imports from this file. `ASSISTANT_LABEL` stays used in `src/lib/tauri.ts` for `setInteractive`.

- [ ] **Step 4: Verify the app starts and the pet is intact**

Run: `pnpm test` — Expected: PASS.
Run: `pnpm exec tsc --noEmit` — Expected: no unused-import or missing-symbol errors. Deliberately **not** `pnpm build`, which the Execution Notes do not name as evidence and whose `package.json` definition is `tsc && vite build`: the extra step runs a full production bundle, which is not this task's concern and reports chunk-size noise about the 2.24 MB sheet. The stated purpose is served by `tsc` alone, because `tsconfig.json:19-20` sets `noUnusedLocals` and `noUnusedParameters` — those fail on exactly the leftovers this task can create, such as a stranded `getCurrentWindow` or `ASSISTANT_LABEL` import in `App.tsx`.
Run: `cargo check --manifest-path src-tauri/Cargo.toml` — Expected: no errors and no warnings. This is this task's real automated evidence, and the Execution Notes promise it here for a reason: Task 11 is the only task that touches Rust, and its failure mode is a compile error or a startup panic — neither of which `pnpm test` or `tsc` can see. Deleting `OVERLAY_LABEL` while leaving a use behind, or leaving the `expect` on a window that no longer exists, fails here instead of in a GUI nobody is watching.
Run: `pnpm tauri dev`.
Expected:
- The app launches with **no panic** — in particular no `the 'overlay' window is declared in tauri.conf.json` panic, which is what a half-finished removal produces.
- The pet idles at bottom-centre with the panel beside it.
- Stats still update once a second (the `useSystemStats` poll is unchanged).
- Every global shortcut still works. Verified against the registrations in `src-tauri/src/lib.rs:21-30` rather than against a remembered list — there are seven, and an earlier draft of this step named only four: `Alt+Space` (toggle assistant), `⌃⌥P` (point here), `⌃⌥F` (follow), `⌃⌥D` (go home), `⌃⌥T` (talk test), `⌃⌥H` (toggle cursor), `⌃⌥S` (stop actions), plus `⌃⇧Q` to quit. `⌃⌥S` matters most here: it is the stop path Task 7 wired to the pet's `error` pose, and retiring the overlay window must not take it out.
- `⌃⌥H` hides the pet **and the panel together**, and pressing it again brings both back. Ruling: this is deliberate, and it is a change from today, where the overlay window's HUD stayed on screen while `⌃⌥H` hid only the pointer triangle. Once this task retires the overlay window the panel exists only inside the pet's rig, so there is no second stats surface left to stay behind — and one surface with one gate (`Pet`'s `cursorVisible` early return, Task 8) is what keeps visibility from needing a second rule kept in sync. The spec left the adjacent question open (design doc §"open questions": "whether the pet hides when the assistant window is hidden"), so the behaviour is stated here as verified rather than left to be discovered. Confirm both come back, and that `Alt+Space` — which forces `cursorVisible` true in `store.ts` — also brings the panel back rather than leaving it stranded.
- Clicking through to the app underneath still works.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/tauri.conf.json src-tauri/src/lib.rs src-tauri/capabilities/default.json src/App.tsx
git commit -m "refactor: retire the overlay window in favour of the single pet stage"
```

---

## Deferred to a follow-on plan

Phases 4–6 of the spec, all additive on top of Task 11:

- **Phase 4 — Mood.** The ladder is already wired to `aggregateTone` (Task 4) and returns `alert`/`slump` (Task 6), so this is mostly tuning plus the one-shot completion callback that resets a reaction to its steady state.
- **Phase 5 — Wander.** Autonomous roaming: a target-picking function feeding `resolveLocomotion`'s `previous`, plus the "stop roaming when hot" rule from spec §10.4. Also the point at which the panel becomes visible during wander, per Task 10's `panelVisible` conditional.
- **Phase 6 — Gaze.** The manifest and `frameOffset` already handle the 16-frame strip across rows 9–10 (Task 1), and `state.ts` is untouched by it. Needs the 10 Hz cursor poll, 16-sector quantisation, the 24px dead zone, the 1200ms idle reset, and the `mirrorCodexV2GazeIndex` mirror rule.

Also still deferred, unchanged from the spec: a **grabbable pet** (§9) and **multi-monitor roaming** (§8.1).
