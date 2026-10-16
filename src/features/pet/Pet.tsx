import { useCallback, useEffect, useRef, useState } from "react";
import petJson from "../../assets/pets/mimo/pet.json";
import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp";
import type { GridPoint } from "../../lib/schemas";
import { useAssistantStore } from "../assistant/store";
import { useCursorPosition } from "../assistant/useAssistant";
import { Hud } from "../hud/Hud";
import { aggregateTone, type Tone } from "../hud/tone";
import { useSystemStats } from "../hud/useSystemStats";
import { PetSprite, usePetStylesheet } from "./PetSprite";
import { PET_SCALE } from "./keyframes";
import { GRID_MAX, resolveLocomotion } from "./locomotion";
import { parsePetManifest } from "./manifest";
import { resolvePetAnimation, resolveSprite } from "./state";
import { useLegs } from "./useLegs";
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

  const previousTone = useRef<Tone | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const [spent, setSpent] = useState<string | null>(null);

  // Where the pet actually *is*, in grid units, for the one caller that needs the truth rather
  // than a target: `useLegs`'s cancel, which re-anchors a leg the pet has stopped mid-way
  // through (spec §4.4). The rig anchors its **bottom-centre** on the coordinate, so those are
  // the two coordinates read back — `x` is the box's horizontal centre (the `-translate-x-1/2`
  // is inside `getBoundingClientRect`, so the box is already shifted) and `y` its bottom. Pixels
  // convert back to grid on the same `0-1000` against the viewport that the rig's `%` resolves
  // against. The measurement is the *clamped* one, which is right: the clamp is where the pet is
  // drawn, and it is what a next leg would have to walk from. `null` when there is no rig.
  // Callback-stable because it closes over a ref and nothing else, which lets `cancel` be
  // stable too — an unstable `cancel` in a later effect's deps would re-fire it every render.
  const measure = useCallback((): GridPoint | null => {
    const box = rigRef.current?.getBoundingClientRect();
    if (!box) return null;
    return {
      x: ((box.left + box.width / 2) / window.innerWidth) * GRID_MAX,
      y: (box.bottom / window.innerHeight) * GRID_MAX,
    };
  }, []);

  // The query hands back `undefined` until it has a reading; `resolveLocomotion`
  // distinguishes only "a point" from "no point", so the two collapse to `null`.
  const { target } = resolveLocomotion({
    mode,
    pointer,
    liveCursor: liveCursor ?? null,
  });

  // Everything about *how* the pet gets there — the leg's duration, its facing, whether it is
  // still walking, and where it stopped if the leg was cancelled — is the hook's (spec §5).
  const legs = useLegs(target, { reducedMotion, measure });

  const tone = aggregateTone(stats);
  const choice = resolvePetAnimation({
    activity,
    hasPending: pending !== null,
    talking,
    tone,
    previousTone: previousTone.current,
    travelling: legs.travelling,
    suppress: spent,
  });

  useEffect(() => {
    previousTone.current = tone;
  }, [tone]);

  // `spent` holds a one-shot that has already played, and it clears when that one-shot's
  // *trigger* falls — NOT when the ladder falls through, because the ladder falls through
  // precisely *because* of the suppression, so clearing it there hands the suppressed name
  // straight back. What that costs depends on where the fall-through landed. On a *different*
  // name — greet falling through to idle, or an error slump to idle on a machine that is not
  // hot — the class changes on the way back, and a changed `animation-name` starts a fresh
  // animation, so the one-shot replays for as long as its trigger holds: greet twice across
  // `talking`'s 3000ms rather than once (greet is 2 × 700ms), and a persistent
  // `activity === "error"` restarts slump every 2440ms. On the *same* name — the hot slump,
  // which the ladder returns with or without `spent` — the class never changes and a finished
  // finite animation does not restart, so nothing replays there.
  // The effect cannot re-run itself whatever it returns: its deps are `[talking, activity,
  // tone]` and `setSpent` moves none of them, so `return prev` is React's bail-out on an
  // unchanged value, not a guard against a loop.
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
  const sprite = resolveSprite(choice.name, legs.facesLeft);

  // The panel travels with the pet, so it is only shown where the pet *rests*: in
  // `following` and `pinned` the pet sits under the pointer, and a panel glued there would
  // cover the very thing the user is pointing at. `mode` rather than `cursorMode`: a
  // reduced-motion user is pinned to `docked`, and reading `cursorMode` would take their
  // panel away permanently.
  const panelVisible = mode === "docked";
  // Heuristic, not a computed fit: the rig's right edge sits 72px past the anchor and the
  // panel needs `w-[240px]` plus `ml-3`'s 12px, so its right edge lands at `0.6W + 324px`
  // and fits while the window is at least 810px wide. That is the *right* branch's
  // condition; the left branch is looser (it needs `W ≥ 540`), so 810 covers both. The
  // width in question is the primary monitor's, since `fit_to_primary_monitor` sizes the
  // window to the display and `tauri.conf.json` marks it `resizable: false`.
  // **The flip cannot fire today, which is worth knowing rather than discovering.** The
  // panel is visible only in `docked`, and `resolveLocomotion` sends every mode that is not
  // pinned-with-pointer or following-with-reading to `home` *without consulting the
  // pointer* — so `target` is always `HOME_POINT` (500, 950) whenever this line runs, and
  // `500 > 600` is false. It stays because spec §11 phase 3 asks for it and phase 5's
  // wander is where it comes alive; the one reachable case now is a `⌃⌥D` return from the
  // far right, where `target` jumps home while the rig is still mid-transition, mounting
  // the panel on the right of a pet that is briefly still near the edge.
  const panelOnLeft = target.x > 600;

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
      ref={rigRef}
      className="pointer-events-none fixed top-(--y) left-(--x) -translate-x-1/2 -translate-y-full transition-[top,left] ease-out"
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
      // The cost, recorded because "in every mode" is untrue inside the clamp's bands: `--y`
      // is pinned across the top `PET_HEIGHT` px of the viewport and `--x` across the outer
      // `PET_WIDTH / 2` px each side — on this machine's ~1280×832 viewport that is y ≤ 187.5
      // grid, and x ≤ 56.25 or x ≥ 943.75. Inside those bands the pet stops moving while the
      // coordinate it follows sits above its head or just off its flank, so `travelling` keeps
      // it running on the spot. That is the accepted price of never losing the indicator.
      style={{
        "--x": `clamp(${PET_WIDTH / 2}px, ${legs.target.x / 10}%, calc(100% - ${PET_WIDTH / 2}px))`,
        "--y": `clamp(${PET_HEIGHT}px, ${legs.target.y / 10}%, 100%)`,
        // The leg's own duration, in place of the uncalibrated flat `duration-500` this used to
        // carry: one speed (`PET_SPEED_PX_PER_S`) turns into a per-leg time, so a short hop is
        // not a crawl and a cross-screen walk is not a sprint (spec §5.2-§5.3). The easing
        // stays `ease-out` above — a taste call for a human eye, not a number to guess at (§10).
        transitionDuration: `${legs.durationMs}ms`,
      } as React.CSSProperties}
    >
      <PetSprite
        pet={pet}
        animation={sprite.name}
        flip={sprite.flip}
        // Report only a spent *one-shot*. `slump` is finite on both of its branches,
        // but the hot-machine branch is a steady state (§10.4), so reporting it would
        // set `spent` to "slump" while `choice.oneShot` stays false — and the clearing
        // effect above only re-runs when `talking`, `activity` or `tone` changes, so the
        // stale suppress would hold while `activity === "error"` and swallow that error's
        // slump entrance. It clears through those guards, not by another one-shot playing.
        onAnimationEnd={() => {
          if (choice.oneShot) setSpent(choice.name);
        }}
      />
      {/* `Hud`'s root is `flex size-full`, so it takes its width from this wrapper — and only
          the `w-[240px]` half is load-bearing, since the wrapper's height is auto and the
          panel is content-height. The rig's `pointer-events-none` is inherited, so the panel
          is display-only: no drag, and `Metric`'s `title` tooltip is unreachable too. That is
          what spec §9 requires of the fullscreen stage, and it costs nothing Step 1 had not
          already removed — the drag handler was `Hud`'s only event handler, so the tooltip is
          the sole capability lost that was not leaving anyway. */}
      {panelVisible ? (
        <div
          className={`absolute top-1/2 w-[240px] -translate-y-1/2 ${
            panelOnLeft ? "right-full mr-3" : "left-full ml-3"
          }`}
        >
          <Hud />
        </div>
      ) : null}
    </div>
  );
}
