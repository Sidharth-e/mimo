import { useCallback, useEffect, useRef, useState } from "react";
import petJson from "../../assets/pets/mimo/pet.json";
import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp";
import type { GridPoint } from "../../lib/schemas";
import { HOME_POINT, useAssistantStore, type CursorMode } from "../assistant/store";
import { useCursorPosition } from "../assistant/useAssistant";
import { Hud } from "../hud/Hud";
import { aggregateTone, type Tone } from "../hud/tone";
import { useSystemStats } from "../hud/useSystemStats";
import { PetSprite, usePetStylesheet } from "./PetSprite";
import { PET_SCALE } from "./keyframes";
import { GRID_MAX, resolveLocomotion } from "./locomotion";
import { parsePetManifest } from "./manifest";
import { freezesLegOnLeave, resolvePresence, type Presence, type PresenceInput } from "./presence";
import { resolvePetAnimation, resolveSprite } from "./state";
import { useInputIdleSeconds } from "./useInputIdle";
import { useLegs } from "./useLegs";
import { usePrefersReducedMotion } from "./useReducedMotion";
import { useWander } from "./useWander";

const pet = parsePetManifest(petJson);

// The rig's clamp below needs the pet's rendered box in CSS pixels, not its grid position:
// 144 × 156 for the bundled sheet at `PET_SCALE` 0.75.
const PET_WIDTH = pet.frameWidth * PET_SCALE;
const PET_HEIGHT = pet.frameHeight * PET_SCALE;

// Where the pet is *sent*, in presence's own precedence — §4.3's halt, §7's roam, §4's parked
// rows, then §6.2's exit. Module scope and an if-chain rather than a nested ternary, so each
// branch can say why it sits where it does; the order is the spec's and is not to be re-derived.
function resolveLegTarget(args: {
  presence: Presence;
  cursorMode: CursorMode;
  /** The target the pet was last sent to under a presence that was not `halted` (§4.3). */
  previousTarget: GridPoint;
  wander: GridPoint | null;
  locomotionTarget: GridPoint;
}): GridPoint {
  // A hot machine stops the pet where it stands, so the target it *already had* stays: it is
  // what the pet was walking to, and a fresh target here would walk it home — the opposite of
  // calm, and a bug the cancel below only papers over. Deliberately not `legs.target`, which a
  // cancel has already moved to the point the pet froze at (§4.4).
  if (args.presence === "halted") return args.previousTarget;
  // A drawn target — or, for the render before `useWander`'s effect has drawn one, the target the
  // pet was last sent to under a non-`halted` presence. That fallback is not a placeholder: it is
  // the value `useLegs` is still armed for, so returning it commits **no leg**, while `HOME_POINT`
  // arms a leg to the wrong place and spends §4.4's re-anchor on it — `useLegs` consumes `frozen`
  // for the leg a new target arms, so the *drawn* target would then be measured from home while the
  // pet stands where a cancel left it (wrong ground speed, possibly a wrong mirror, §5.2). The
  // armed target leaves `frozen` in place, and the real leg measures from the point the pet froze
  // at, which is §4.3's "resumes from wherever the pet is standing".
  if (args.presence === "roaming") return args.wander ?? args.previousTarget;
  if (args.presence === "parked") {
    // Parked at the dock is home. Parked while following or pinned is the pointer, which must
    // still win there and is not a "home": `resolveLocomotion` stays live for exactly these two
    // modes, and §4's row 3 is why they are parked rather than roaming.
    //
    // There is deliberately no `⌃⌥D` branch anywhere in this mapping, and its absence is not an
    // oversight (§7.5): `dock()` stamps `requestedAt`, so the hold parks the pet, and a docked
    // pet's target is `HOME_POINT` — which *is* the "come here now" the user asked for. When the
    // hold expires, presence returns to `roaming` and `useWander` draws a *fresh* target, which
    // is the "waits a beat, then resumes wandering" — the beat being the hold itself. No new
    // state, no latched mode, and nothing for this file to do.
    return args.cursorMode === "docked" ? HOME_POINT : args.locomotionTarget;
  }
  // `aside`, and `hidden` — which unmounts the rig below until Task 6's phase machine lands.
  // Both end up as the exit leg (§6.2-§6.4), which is Task 6's override; until it lands they
  // fall through to home.
  return HOME_POINT;
}

export function Pet() {
  usePetStylesheet(pet, spritesheetUrl);

  const { data: stats } = useSystemStats();
  const cursorMode = useAssistantStore((s) => s.cursorMode);
  const cursorVisible = useAssistantStore((s) => s.cursorVisible);
  const pointer = useAssistantStore((s) => s.pointer);
  const activity = useAssistantStore((s) => s.activity);
  const pending = useAssistantStore((s) => s.pending);
  const talking = useAssistantStore((s) => s.talking);
  const requestedAt = useAssistantStore((s) => s.requestedAt);

  const reducedMotion = usePrefersReducedMotion();
  const mode = reducedMotion ? "docked" : cursorMode;

  const { data: liveCursor } = useCursorPosition(cursorVisible && mode === "following");

  // The OS's own idle reading, or `null` where it cannot be read (spec §4.2). `true` because the
  // hook polls itself at `IDLE_POLL_MS` with `refetchIntervalInBackground`, and every threshold it
  // is compared against lives in `presence.ts`, not in the hook. The ticking number is also the
  // only clock this component has: nothing in the store moves when the user simply stops typing,
  // so the cross into `AWAY_AFTER_S`, and the return out of it, are both read here.
  const idleSeconds = useInputIdleSeconds(true);

  const tone = aggregateTone(stats);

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
  // This is the *pointer* target, and no longer the pet's target on its own: presence below
  // outranks it for every case but an explicit follow or point, where §4's row 3 keeps the
  // pointer winning. It stays a live call for those two modes rather than becoming dead code.
  const { target: locomotionTarget } = resolveLocomotion({
    mode,
    pointer,
    liveCursor: liveCursor ?? null,
  });

  // Presence's row 4 is the pose ladder's own "not idle" (base spec §10.2): `activity !== "idle"`,
  // a confirmation pending, or an answer landing. The ladder needs those three apart — they are
  // separate rungs there, with separate one-shots — so the condition is named once here and
  // presence reads it, rather than a second copy of it growing beside the ladder's call.
  const hasPending = pending !== null;
  const busy = activity !== "idle" || hasPending || talking;

  // Task 1's policy, called for the first time: this one value decides where the pet is sent and
  // whether it roams at all, the way `choice` below decides what it plays. The store's stamp is an
  // absolute epoch time and the policy takes an age, so the subtraction belongs here rather than
  // in the store.
  //
  // **One object, two readers**: the policy here and the cancel rule further down. Two calls over
  // two separately-built inputs is how the ladder and the cancel rule drift apart.
  const presenceInput: PresenceInput = {
    cursorVisible,
    mode,
    busy,
    tone,
    reducedMotion,
    idleSeconds,
    explicitRequestMsAgo: requestedAt === null ? null : Date.now() - requestedAt,
  };

  const presence = resolvePresence(presenceInput);

  // §4.4's cancel rule, read off the same input object — `Presence` alone cannot answer it, since
  // `parked` is four different rows of §4's table and only two of them stop the pet where it
  // stands. `freezesLegOnLeave` walks those rows in the policy's own order.
  //
  // Two of its `false` rows look like omissions and are not (they are commented at length in
  // `presence.ts` too, because this is the pair a reader would "fix"):
  // - §6.1's exit run: `hidden` and `aside` own the leg that carries the pet off the edge
  //   (Task 6). A cancel in the same commit freezes the pet where it stands, and since
  //   `exitPoint` is absolute in `x`, no second exit leg is ever committed — Task 6's timer then
  //   culls a pet that never moved.
  // - §7.5's `⌃⌥D`: the hold's parked row *is* the come-here-now, and cancelling it freezes the
  //   pet instead of walking it home.
  const freezesLeg = freezesLegOnLeave(presenceInput);

  const wander = useWander(presence === "roaming", { halfWidthPx: PET_WIDTH / 2 });

  // §4.3's "the target it already had", kept beside the previous presence whose transition it is
  // the remember-half of. The mount value is the mount locomotion target, so a machine that is
  // already hot on the very first render stops the pet where it was drawn, not at `{0, 0}`.
  const previousTarget = useRef<GridPoint>(locomotionTarget);
  const previousPresence = useRef<Presence>(presence);

  const legTarget = resolveLegTarget({
    presence,
    cursorMode,
    previousTarget: previousTarget.current,
    wander,
    locomotionTarget,
  });

  // Everything about *how* the pet gets there — the leg's duration, its facing, whether it is
  // still walking, and where it stopped if the leg was cancelled — is the hook's (spec §5).
  const legs = useLegs(legTarget, { reducedMotion, measure });

  const choice = resolvePetAnimation({
    activity,
    hasPending,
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

  // The remember-half of `halted`: while presence is anything else, this holds the target the
  // pet is being sent to, so the render that goes hot reuses it rather than generating a new one
  // (§4.3). A ref rather than state, because nothing renders *from* it — `resolveLegTarget` reads
  // it on the transition and on no other render.
  useEffect(() => {
    if (presence !== "halted") previousTarget.current = legTarget;
  }, [presence, legTarget]);

  // Leaving `roaming` ends a leg in flight where it stands (§4.4) — when the leave is one of the
  // rows that says so, which is `freezesLeg`'s whole job. The hot case is the reason this exists:
  // a machine that goes hot mid-walk must stop and slump, not glide to its target with the slump
  // already on (`Review Focus 4`), and a tool starting or a follow arriving mid-walk is the same
  // rule. `previousPresence` is what makes it a transition detector — the effect also re-runs
  // whenever `travelling` or `freezesLeg` moves, and without the guard a later leg would be
  // cancelled the moment it began, so a parked pet's pointer-following would freeze the pet on
  // the spot. The cancel itself re-anchors the *next* leg to where the pet actually stopped,
  // which is why nothing here needs to know what `legs.target` currently holds.
  useEffect(() => {
    const wasRoaming = previousPresence.current === "roaming";
    previousPresence.current = presence;
    if (wasRoaming && freezesLeg && legs.travelling) legs.cancel();
  }, [presence, freezesLeg, legs.travelling, legs.cancel]);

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
  // pointer* — so `locomotionTarget` is always `HOME_POINT` (500, 950) whenever this line
  // runs, and `500 > 600` is false. It stays because spec §11 phase 3 asks for it and phase 5's
  // wander is where it comes alive; the one reachable case now is a `⌃⌥D` return from the
  // far right, where `locomotionTarget` jumps home while the rig is still mid-transition,
  // mounting the panel on the right of a pet that is briefly still near the edge. The input is
  // the one thing about this line Task 7 changes, to the leg's rendered position via
  // `resolvePanelSide`.
  const panelOnLeft = locomotionTarget.x > 600;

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
