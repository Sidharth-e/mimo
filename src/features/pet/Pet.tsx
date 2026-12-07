import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import petJson from "../../assets/pets/mimo/pet.json";
import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp";
import type { GridPoint } from "../../lib/schemas";
import { SpeechBubble } from "../assistant/SpeechBubble";
import { HOME_POINT, useAssistantStore, type CursorMode } from "../assistant/store";
import { useCursorPosition } from "../assistant/useAssistant";
import { aggregateTone, type Tone } from "../hud/tone";
import { useSystemStats } from "../hud/useSystemStats";
import { PetSprite, usePetStylesheet } from "./PetSprite";
import { PET_SCALE } from "./keyframes";
import { GRID_MAX, resolveLocomotion } from "./locomotion";
import { parsePetManifest } from "./manifest";
import {
  exitPoint,
  exitSide,
  freezesLegOnLeave,
  legDurationMs,
  resolvePresence,
  SLEEP_AFTER_S,
  WAKE_HOLD_MS,
  type Presence,
  type PresenceInput,
} from "./presence";
import { resolvePetAnimation, resolveSprite } from "./state";
import { useInputIdleSeconds } from "./useInputIdle";
import { useLegs } from "./useLegs";
import { usePetVisibility } from "./usePetVisibility";
import { usePrefersReducedMotion } from "./useReducedMotion";
import { usePetHover } from "./usePetHover";
import { useTrailingPoint } from "./useTrailingPoint";
import { useWander } from "./useWander";

const pet = parsePetManifest(petJson);

/** One-shot play animations the pet picks from at random while it rests. */
const PLAY_ANIMATIONS: readonly string[] = ["playLoop", "playSwat", "playTail", "playBall"];
/** Share of roaming dwells that open with a play, and the pause before it (doubled at most). */
const ROAM_PLAY_CHANCE = 0.6;
const ROAM_PLAY_DELAY_MS = 350;
const PLAY_MIN_MS = 8_000;
const PLAY_MAX_MS = 18_000;
/** This many clicks inside the window, and a pat becomes a tickle. */
const TICKLE_CLICKS = 3;
const TICKLE_WINDOW_MS = 1_200;
const HEART_MS = 1_100;
/** How far behind the cursor a following pet trails. */
const FOLLOW_DELAY_MS = 250;
/** A follow step's longest duration: about two cursor polls, so steps chain without a gap. */
const FOLLOW_MAX_LEG_MS = 90;
/** ~2% of the window's width of sideways movement before a following pet turns around. */
const FOLLOW_FACING_DEAD_BAND = 20;

// The rig's clamp below needs the pet's rendered box in CSS pixels, not its grid position:
// 144 × 144 for the bundled sheet at `PET_SCALE` 0.75.
const PET_WIDTH = pet.frameWidth * PET_SCALE;
const PET_HEIGHT = pet.frameHeight * PET_SCALE;

// Where the pet is *sent*, in presence's own precedence — §4.3's halt, §7's roam and §4's parked
// rows. §6.2's exit is deliberately *not* a row here: it is a two-frame sequence that begins before
// this mapping has anything to say, so the call site resolves it and short-circuits the two
// presences below that own it, `out` included. Module scope and an if-chain rather than a nested
// ternary, so each branch can say why it sits where it does; the order is the spec's and is not to
// be re-derived.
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
  // `aside` no longer leaves: the user is at the machine, so the pet gets out of the way by going
  // home to its bottom-right dock, and ⌃⌥H (the latch, `hidden`) is how it leaves altogether.
  if (args.presence === "aside") return HOME_POINT;
  // `hidden` — the one exit presence. Neither reaches this tail as a *walk*: the call
  // site above owns every phase these two can be in — the exit point for `leaving`, for `arriving`'s
  // first frame and for the whole of `out`, the presence target only on `arriving`'s second frame,
  // and by then presence is neither of these two, since `hidden` and `aside` are exactly the values
  // that make `wantVisible` false (§6.1-§6.4). So this value is computed on those renders and armed
  // on none of them; home is inert, which is what the call site's `out` branch is for. The
  // `HOME_POINT` stays because `parked` above is a different question with the same answer, and this
  // comment stays because its absence would read as an oversight.
  return HOME_POINT;
}

// The window's height, kept **live** for `headroom` below rather than read once at render. Module
// scope, because `useSyncExternalStore` resubscribes whenever either of its arguments changes
// identity, and a closure written inside the component would be a new function on every render.
// `null` in the second slot of the store is not needed: there is no server render here to answer.
function subscribeToViewportHeight(onStoreChange: () => void) {
  window.addEventListener("resize", onStoreChange);
  return () => window.removeEventListener("resize", onStoreChange);
}

function readViewportHeight() {
  return window.innerHeight;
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
  const agentPhase = useAssistantStore((s) => s.phase);

  const reducedMotion = usePrefersReducedMotion();
  const mode = reducedMotion ? "docked" : cursorMode;

  const { data: liveCursor } = useCursorPosition(cursorVisible && mode === "following");
  // The pet chases where the cursor *was* FOLLOW_DELAY_MS ago: it trails behind a moving cursor and
  // glides in when it stops, instead of being glued to it.
  const trailingCursor = useTrailingPoint(
    liveCursor ?? null,
    FOLLOW_DELAY_MS,
    cursorVisible && mode === "following",
  );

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

  // A run that ends cleanly — thinking or acting straight back to idle, not to error — earns one
  // celebration. The flag is cleared by the celebration's own end (below), or by the next run.
  const [celebrating, setCelebrating] = useState(false);

  // The user's click on the pet: `petted`, or `tickled` once the clicks come fast. `id` changes
  // on every click, and it is the sprite's key, so a second pat restarts the animation instead of
  // being swallowed by a class that has not changed.
  const [reaction, setReaction] = useState<{ name: string; id: number } | null>(null);
  const clicks = useRef<number[]>([]);
  const [hearts, setHearts] = useState<number[]>([]);
  const onPetClick = useCallback(() => {
    const now = Date.now();
    clicks.current = [...clicks.current.filter((t) => now - t < TICKLE_WINDOW_MS), now];
    const name = clicks.current.length >= TICKLE_CLICKS ? "tickled" : "petted";
    setReaction({ name, id: now });
    setHearts((h) => [...h.slice(-5), now]);
    window.setTimeout(() => setHearts((h) => h.filter((t) => t !== now)), HEART_MS);
  }, []);

  const [playing, setPlaying] = useState<string | null>(null);
  const lastPlay = useRef<string | null>(null);
  const playedThisRest = useRef(false);
  const previousActivity = useRef(activity);
  useEffect(() => {
    const before = previousActivity.current;
    previousActivity.current = activity;
    if ((before === "thinking" || before === "acting") && activity === "idle") setCelebrating(true);
    else if (activity !== "idle") setCelebrating(false);
  }, [activity]);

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
    liveCursor: trailingCursor,
  });

  // Presence's row 4 is the pose ladder's own "not idle" (base spec §10.2): `activity !== "idle"`,
  // a confirmation pending, or an answer landing. The ladder needs those three apart — they are
  // separate rungs there, with separate one-shots — so the condition is named once here and
  // presence reads it, rather than a second copy of it growing beside the ladder's call.
  const hasPending = pending !== null;
  const bubble = useAssistantStore((s) => s.bubble);
  // A live run or an unread message holds the pet on screen. Without the run term the pet left
  // during planning (activity is still idle then) and the away rule ran it off while the user was
  // typing; without the bubble term it left as soon as the answer arrived.
  const busy = activity !== "idle" || hasPending || talking || agentPhase !== "idle" || bubble !== null;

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

  const policyPresence = resolvePresence(presenceInput);

  // Away long enough, a roaming pet stops drawing new targets and naps where it is (see `wander`).
  const asleep =
    policyPresence === "roaming" && idleSeconds !== null && idleSeconds >= SLEEP_AFTER_S;

  // Waking. The input that ends a nap is the same input that sends the pet aside, so on its own the
  // pet would leave the instant the user moved and nobody would ever see it asleep. For
  // `WAKE_HOLD_MS` after a nap ends that way the pet is held where it slept — `halted`, which is
  // exactly "visible, and keep the target it already had" — and plays `wake`; then the away rule
  // has it. The edge is detected during the render, like `useLegs`' leg, so the policy's `aside`
  // never reaches the visibility machine even for one commit: one commit is enough to start the
  // exit run, and the hold would then turn the pet around mid-flight.
  const [wasAsleep, setWasAsleep] = useState(false);
  const [wakeHeld, setWakeHeld] = useState(false);
  let woke = wakeHeld;
  if (asleep !== wasAsleep) {
    setWasAsleep(asleep);
    if (wasAsleep && policyPresence === "aside") {
      setWakeHeld(true);
      woke = true;
    }
  }
  useEffect(() => {
    if (!wakeHeld) return;
    const id = window.setTimeout(() => setWakeHeld(false), WAKE_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [wakeHeld]);
  // Only ever overrides `aside`: anything else the policy says once the user is back — a run
  // starting, a summon, the latch — outranks a pet rubbing its eyes.
  const waking = woke && policyPresence === "aside";

  // The cursor over the pet: it stops where it is and looks at the user, and the window takes
  // clicks there so the pet can be petted. Off while the agent drives the mouse or the prompt or a
  // confirmation owns the window (see `usePetHover`).
  const open = useAssistantStore((s) => s.open);
  const running = useAssistantStore((s) => s.runStartedAt !== null);
  // Docked only: following or pointing, the cursor sits on the pet by design, and a hover there
  // would stop the very chase the user asked for.
  const hovered = usePetHover(
    rigRef,
    cursorVisible && mode === "docked" && !open && !hasPending && !running,
  );

  // Both holds stand the pet still with the target it already had, which is `halted`'s meaning;
  // only the two presences that move the pet on their own are overridden.
  const held = (waking || hovered) && (policyPresence === "aside" || policyPresence === "roaming");
  const presence: Presence = held ? "halted" : policyPresence;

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

  // A napping pet draws no new targets. With no drawn target `resolveLegTarget` falls back to the
  // target already armed, so no leg starts and a leg in flight finishes first.
  const wander = useWander(presence === "roaming" && !asleep && playing === null, { halfWidthPx: PET_WIDTH / 2 });

  // §4.3's "the target it already had", kept beside the previous presence whose transition it is
  // the remember-half of. The mount value is the mount locomotion target, so a machine that is
  // already hot on the very first render stops the pet where it was drawn, not at `{0, 0}`.
  const previousTarget = useRef<GridPoint>(locomotionTarget);
  const previousPresence = useRef<Presence>(presence);

  // Where the pet's runs are measured from, and the exit's only input (§6.1-§6.2). The exit leg's
  // target, the side it leaves by and its duration are all read from this ref and never from
  // `legs.target`: once `leaving` starts the leg's target *is* the exit point, so
  // `legDurationMs(legs.target, exitLeg, …)` collapses to `MIN_LEG_MS` (120ms) and the phase machine
  // culls the pet 120ms into a run it has not finished.
  //
  // **It mirrors `legs.origin`, unconditionally, and that is round 2's correction.** This value used
  // to be written only while `phase === "in"`, from `legs.target` — and both halves of that were
  // wrong for a run that begins *during* a run. `legs.target` is a destination, so the value was
  // stale the moment a run began; and the phase gate meant an exit beginning during `arriving` (the
  // entrance the user interrupts by moving the mouse) never refreshed it at all, so the phase timer
  // was armed for the pre-exit distance while the run was walking the entrance's — the rig
  // unmounted mid-window, §6.1's symptom, reached by the path the old rule was written to close.
  // `legs.origin` is the point `useLegs` itself measures a run from (`frozen ?? armedFor`), so the
  // side, the exit point and `legMs` are the run's own arithmetic, and the timer's duration is the
  // run's declared duration by identity rather than by coincidence.
  //
  // A ref and not a value read directly, because of an ordering that cannot be untangled: the
  // geometry depends on the origin, the origin comes out of `useLegs`, and `useLegs` is called
  // *below* this line — its target is the phase's, so it cannot move up. The read is therefore the
  // committed value; the write below is unconditional, so the two agree. Leg state changes only
  // during a render of this component and the mirror is written on every one of them, which means
  // the value at the render a run begins is the one `useLegs` read when it armed that run. Seeded
  // with the mount locomotion target, the same value `previousTarget` starts from, so a pet summoned
  // before it has ever been drawn still has a place to come in from.
  //
  // What this does *not* fix, and cannot: `legs.origin` is a target, so a pet interrupted mid-leg is
  // somewhere between it and the leg's target. The timer and the run agree with each other, but both
  // are approximate about where the pet was painted — a step fast or slow, and, for a pet picked up
  // far into a long leg, possibly the farther edge. Bounded by how far into the leg the interruption
  // came, and the alternative is a DOM read per leg (§5's one read is the cancel's).
  const origin = useRef<GridPoint>(locomotionTarget);

  // §6.2's one visibility bit. The latch (`cursorVisible`) and the away rule (`aside`) are two
  // inputs and one answer, and **the latch itself is never written by the automatic behaviour** —
  // which is what keeps "get out of the way while I work" and "stay gone until I summon you" from
  // fighting each other.
  const wantVisible = cursorVisible;

  // The exit geometry, read from the origin above. `window.innerWidth` here is the same read
  // `useLegs` makes and is safe for the same reason (Task 4): it precedes the commit that writes
  // the position. `exitPoint` is absolute in `x` and idempotent — run twice on its own output it
  // returns that output — so recomputing it on every render of a run is a no-op rather than a creep,
  // which matters because the run has to be re-rendered (`useLegs` feeds `travelling` back into the
  // pose ladder) and a target that crept would arm a new leg each time. Idempotence is also what
  // holds the side still once a run is under way: the origin of a run is the exit point itself, and
  // `exitSide` of either exit point is the edge that produced it.
  const exiting = exitSide(origin.current.x);
  const exitLeg = exitPoint(exiting, origin.current, {
    windowWidth: window.innerWidth,
    halfWidthPx: PET_WIDTH / 2,
  });
  // The duration of a run starting from the origin above — the same two points `useLegs` computes
  // `durationMs` from, so this is the run's declared duration and not an estimate of it. That
  // equality is what the leaving timer's correctness rests on.
  const legMs = legDurationMs(origin.current, exitLeg, window.innerWidth);

  const { phase } = usePetVisibility({ wantVisible, legMs, reducedMotion });

  // The two run phases are the only ones whose target may sit outside 0-1000, and `--x`'s clamp is
  // what would stop the pet half on screen while the phase timer culled it (see the wrapper's
  // style below, where the pair is commented).
  const clampLifted = phase === "leaving" || phase === "arriving";

  // §6.4's entrance is two frames, and this is what orders them: the render `arriving` begins on
  // targets the exit point with `--x`'s clamp still lifted, so the rig *mounts* outside the
  // window, and the frame after — the one this effect's `setArrived` produces — targets where
  // presence says, so the transition carries the pet in rather than starting from wherever the
  // browser last painted. A passive effect is exactly one painted frame; `useLayoutEffect` would
  // run before the browser had shown the outside position and collapse the two frames into the one
  // ordering this exists to avoid. The cleanup is what makes a *second* entrance start outside
  // again: it fires when the phase leaves `arriving` in either direction, so `arrived` is false by
  // the next one.
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (phase !== "arriving") return;
    setArrived(true);
    return () => setArrived(false);
  }, [phase]);

  // Where presence would send the pet if the exit did not exist. Computed every render — one of its
  // rows reads the ref above — and read only where presence is the whole answer: `in`, and
  // `arriving`'s second frame. The three exit phases target the exit point instead.
  const presenceTarget = resolveLegTarget({
    presence,
    cursorMode,
    previousTarget: previousTarget.current,
    wander,
    locomotionTarget,
  });

  // **The exit legs are resolved here, above `resolveLegTarget`, and not by teaching that function
  // a `phase`.** `arriving` is a two-frame sequence — the exit point first, then the presence
  // target — that has no place in a pure presence→target mapping, and splitting one precedence
  // across a function and its call site is how the order gets re-derived. So the mapping keeps its
  // four presence rows and this one expression owns the exit.
  //
  // **`out` targets the exit point too, and that is round 2's finding 4.** It used to fall through
  // to the presence target, which for `hidden` and `aside` is `HOME_POINT` — so the pet stood armed
  // for home while it was off screen, and the entrance's first frame measured its facing and its
  // duration from home rather than from the edge it left by. §6.4 wants the pet carried in *from
  // that edge*, and it now is: `out` leaves `armedFor` at the exit point, so the walk-in leg is
  // armed from the edge. It also makes the comment above `resolveLegTarget`'s tail true rather than
  // aspirational — home is computed during `out` and then not used, which is what "inert" means.
  const legTarget =
    phase === "arriving" ? (arrived ? presenceTarget : exitLeg)
    : phase === "leaving" ? exitLeg
    : phase === "out" ? exitLeg
    : presenceTarget;

  // Everything about *how* the pet gets there — the leg's duration, its facing, whether it is
  // still walking, and where it stopped if the leg was cancelled — is the hook's (spec §5).
  // Following is a chase, re-targeted every cursor poll: short linear steps keep the pet on the
  // cursor (see `useLegs`' `maxLegMs`), and a wider dead band stops small wiggles flipping it.
  const following = mode === "following" && presence === "parked";
  const legs = useLegs(legTarget, {
    reducedMotion,
    measure,
    maxLegMs: following ? FOLLOW_MAX_LEG_MS : undefined,
    facingDeadBand: following ? FOLLOW_FACING_DEAD_BAND : undefined,
  });

  // The mirror (see the origin ref above): written on every render, from the hook's own value, so
  // the render after this one measures any run that begins there from the point that run will
  // actually be armed from.
  origin.current = legs.origin;

  // A pet the user reaches for stops, rather than finishing the flight it was on under the cursor.
  useEffect(() => {
    if (hovered && legs.travelling) legs.cancel();
  }, [hovered, legs.travelling, legs.cancel]);

  // Random play while the pet is resting: nothing to do, not flying, not napping, not being
  // touched. Two cadences, because rest means two different things:
  // - roaming, a rest is one of `useWander`'s 2-6s dwells between flights — shorter than any
  //   fixed delay worth having, which is why play never used to show there. So a dwell *starts*
  //   with a play, ROAM_PLAY_CHANCE of the time and at most once, and the wander waits for it.
  // - resting at the bottom while the user works, a play every PLAY_MIN_MS-PLAY_MAX_MS.
  // The animation's own end clears `playing`. The same play never runs twice in a row.
  const restful =
    cursorVisible &&
    !busy &&
    tone !== "hot" &&
    !legs.travelling &&
    !asleep &&
    !waking &&
    !hovered &&
    reaction === null &&
    !celebrating;
  const roamingRest = presence === "roaming";
  useEffect(() => {
    if (!restful) {
      playedThisRest.current = false;
      setPlaying(null);
      return;
    }
    if (playing !== null) return;
    let delay: number;
    if (roamingRest) {
      if (playedThisRest.current || Math.random() > ROAM_PLAY_CHANCE) return;
      delay = ROAM_PLAY_DELAY_MS + Math.random() * ROAM_PLAY_DELAY_MS;
    } else {
      delay = PLAY_MIN_MS + Math.random() * (PLAY_MAX_MS - PLAY_MIN_MS);
    }
    const id = window.setTimeout(() => {
      playedThisRest.current = true;
      const choices = PLAY_ANIMATIONS.filter((name) => name !== lastPlay.current);
      const next = choices[Math.floor(Math.random() * choices.length)];
      lastPlay.current = next;
      setPlaying(next);
    }, delay);
    return () => window.clearTimeout(id);
  }, [restful, playing, roamingRest]);

  const choice = resolvePetAnimation({
    activity,
    hasPending,
    talking,
    tone,
    previousTone: previousTone.current,
    travelling: legs.travelling,
    celebrating,
    asleep,
    waking,
    reaction: reaction?.name ?? null,
    hovered,
    playing,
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

  // The remember-half of `halted`: while presence is anything else **and the pet is present**,
  // this holds the last target the pet was sent to under a non-`halted` presence, so the render
  // that goes hot reuses it rather than generating a new one (§4.3). A ref rather than state,
  // because nothing renders *from* it — `resolveLegTarget` reads it on the transition and on no
  // other render.
  //
  // **`phase === "in"` narrows it from "the pet's target" to "the pet's target while it is here",
  // and that is load-bearing, not tidiness.** This ref is a *presence* target; `legTarget` is a
  // *phase* target for the whole of `leaving` and the first frame of `arriving`, where it is the
  // exit point — a coordinate deliberately outside 0-1000. Written ungated, the exit point comes
  // straight back out of the `halted` row above on whatever render goes hot next, and the failing
  // path is ordinary: the user moves the mouse and the pet sets off for the edge (`aside` →
  // `leaving`, with `cursorVisible` still true, which is why the hot row can still win afterwards),
  // and the machine goes hot mid-run — a build or a test suite starting, which is when it does.
  // `halted` makes `wantVisible` true, so the failsafe sends the phase to `arriving`; frame 1
  // continues the run to the edge, and frame 2's presence target resolves through the `halted` row
  // to this ref, which is the exit point. The pet then stands clamped at the window edge, half on
  // screen, for as long as the tone is hot — instead of coming in and slumping, which is the whole
  // of §4.3. With the gate the same render resolves to the last in-range point and the pet walks
  // in.
  //
  // This ref and the `origin` above are the file's two pieces of remembered position, and they
  // remember different things on purpose: this one is a *presence* target, held still through a run
  // so a halt reuses the leg the pet was already walking; `origin` is the *run* origin, which
  // follows the leg state every render because the exit has to be measured from where the run will
  // start. Do not widen this back to the faithful-looking mirror of `legTarget`, and do not
  // collapse the two; `phase` is in the dependency list for the return trip — the render
  // `arriving` → `in` re-runs this effect, so
  // the ref picks the presence target back up on that render's commit rather than waiting for the
  // next presence change.
  useEffect(() => {
    if (presence !== "halted" && phase === "in") previousTarget.current = legTarget;
  }, [presence, phase, legTarget]);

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

  // `out` is the one phase in which the **rig** renders nothing: a pet that is *leaving* is still
  // on screen (that is the whole gesture), and one that is *arriving* has to be mounted at the
  // outside position for the run in to have somewhere to start. **It is a conditional around the
  // rig and not an early return** (spec §9): the bubble now lives in the wrapper beside the rig,
  // and a message must never be lost to the pet's absence — the latch is absolute (§4 row 1), so
  // an answer arriving while the pet is latched away would be invisible if this returned early.
  // The wrapper therefore renders in every phase, and the bubble is one of its children in all of
  // them: this bit and `headroom` below are the two facts it anchors from.
  const petDrawn = phase !== "out";

  // The room the bubble has above the pet's head, in CSS pixels, or `null` when the pet is not on
  // screen at all — §9's other anchor. It is **derived from data, not read off the rig** (which is
  // mid-transition whenever it is interesting): `feetPx` is what the wrapper's `--y` resolves to,
  // `clamp(PET_HEIGHT px, y%, 100%)` term for term, and the head is that less the pet's own box.
  //
  // **Both halves of the clamp are mirrored rather than argued away.** The floor is `PET_HEIGHT`
  // because it is the one that binds; the ceiling is the window's height because a future `y` above
  // `GRID_MAX` would otherwise leave this side reporting *more* room than the CSS has, and the
  // failure mode of that is silent — the pet anchor taken with too little room, the message's first
  // lines past the top edge, no test and no log to say so. Two `Math` calls are cheaper than an
  // invariant nobody can test.
  //
  // The height is **live**, through `useSyncExternalStore`, rather than a `window.innerHeight`
  // captured on the last render: `--y`'s percentage re-resolves against the window on every frame,
  // so a snapshot drifts from the height CSS is actually using the moment the window changes size —
  // 832 → 700 with a 600px message leaves this claiming 634 of room against a true 509, which keeps
  // the pet anchor and puts the message's top 99px, five lines, off the window's edge, silently.
  // `resizable: false` is true of the window's own frame and says nothing about the *value's*
  // lifetime, and a display change moves the window between screens of different heights anyway.
  // This is the one place that differs from `useLegs`'s and `useWander`'s "a resize is picked up by
  // the next leg" stance, and the difference is the point: a leg's geometry is a snapshot that CSS
  // then interpolates with, while this value has to agree with a live percentage.
  //
  // It is handed to the bubble rather than answered here because the question it settles — does the
  // room hold the message? — needs the bubble's own height, and only the bubble can measure that:
  // its text wraps inside a fixed 260px, so its height is a fact about the message and nothing in
  // this file. The question is not academic: the floor above puts the head at the window's top edge
  // for a pet standing high, which leaves no room at all, and a bubble anchored there would be
  // entirely off screen at *every* message length rather than only at long ones.
  const viewportHeight = useSyncExternalStore(subscribeToViewportHeight, readViewportHeight);
  const feetPx = Math.min(
    viewportHeight,
    Math.max(PET_HEIGHT, (legs.target.y / GRID_MAX) * viewportHeight),
  );
  const headroom = petDrawn ? feetPx - PET_HEIGHT : null;

  // Spec §8.3's two flip rules compose only for a sheet whose directional rows share a
  // facing. This sheet's do not — it is drawn largely facing left — so `resolveSprite` fixes
  // the row per animation and lets `facesLeft` drive the mirror alone, inverted. Swapping the
  // row *and* mirroring cancelled, and the pet moonwalked rightward. That function's doc
  // comment carries the measurements and the one row the convention does not fit.
  const sprite = resolveSprite(choice.name, legs.facesLeft);


  return (
    // **The coordinate wrapper** (spec §9). `--x` and `--y` used to live on the rig and they moved
    // up here because *two* elements read them now — the rig and the bubble above its head. It is
    // `inset-0` so nothing about the arithmetic changed: every `%` inside the pair, and every
    // `100%` in the bubble's own placement, resolves against the window exactly as it did when
    // this style lived on the rig. It is `pointer-events-none` and both children inherit it; the
    // wrapper *is* the whole window, so it must not be a hit box.
    <div
      className="pointer-events-none fixed inset-0"
      style={{
        // **The pair is conditional, and only half of it is.** `--x`'s clamp comes off for the two
        // run phases (§6.2): the exit's target is outside 0-1000 by construction, and a clamped
        // anchor would pin the pet half on screen while the phase timer culled it a leg later.
        // `--y`'s clamp stays in every phase, because the pet leaves *sideways* — the exit point
        // carries `y` through unchanged, so there is nothing vertical to unclamp and an unclamped
        // `--y` would only re-open the feet-below-the-window bug the clamp exists to close. Inside
        // `arriving` the lift is invisible on purpose: the second frame targets the presence point,
        // which is always in range, and an in-range value clamps to itself.
        "--x": clampLifted
          ? `${legs.target.x / 10}%`
          : `clamp(${PET_WIDTH / 2}px, ${legs.target.x / 10}%, calc(100% - ${PET_WIDTH / 2}px))`,
        "--y": `clamp(${PET_HEIGHT}px, ${legs.target.y / 10}%, 100%)`,
        // Two more values published for the bubble, which is the other reader of the pair above.
        // **`--pet-h`** is the pet's own box height: the coordinate is the pet's *feet* and the
        // bubble sits above its *head*, so it has to subtract this. Declared here rather than
        // written there because `PET_HEIGHT` is this file's — the manifest's
        // `frameHeight × PET_SCALE` — and `SpeechBubble` has no manifest of its own.
        // **`--leg-ms`** is the duration the pair above is being moved over — the same number the
        // rig's own `transitionDuration` carries, and it has to be: the pair holds a *target*, and
        // the rig reaches it by transitioning, so an element positioned from the pair but not
        // transitioning it would sit above the pet's destination and wait for it. It is shared
        // through the wrapper because the bubble is the rig's *sibling* — it inherits these, and
        // cannot read the rig's inline style.
        "--pet-h": `${PET_HEIGHT}px`,
        "--leg-ms": `${legs.durationMs}ms`,
      } as React.CSSProperties}
    >
      {petDrawn ? (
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
        <div
          ref={rigRef}
          className="pointer-events-none absolute top-(--y) left-(--x) -translate-x-1/2 -translate-y-full transition-[top,left] ease-out"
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
            // The leg's own duration, in place of the uncalibrated flat `duration-500` this used to
            // carry: one speed (`PET_SPEED_PX_PER_S`) turns into a per-leg time, so a short hop is
            // not a crawl and a cross-screen walk is not a sprint (spec §5.2-§5.3). The easing
            // stays `ease-out` above — a taste call for a human eye, not a number to guess at (§10).
            transitionDuration: `${legs.durationMs}ms`,
            // Back-to-back `ease-out` steps decelerate at the end of every poll; linear steps
            // chain into one smooth motion.
            transitionTimingFunction: following ? "linear" : undefined,
          } as React.CSSProperties}
        >
          {hearts.map((id, i) => (
            <span
              key={id}
              aria-hidden="true"
              className="pet-heart"
              style={{ left: `${35 + ((i * 17) % 30)}%` }}
            >
              ♥
            </span>
          ))}
          {/* The art cannot turn a full circle at this size, so the loop-de-loop's rotation is CSS
              on a wrapper (the sprite's own transform is the mirror). */}
          <div
            className={
              choice.name === "playLoop" ? (sprite.flip ? "pet-spin pet-spin-cw" : "pet-spin") : undefined
            }
          >
          <PetSprite
            key={reaction?.id ?? "pet"}
            pet={pet}
            animation={sprite.name}
            flip={sprite.flip}
            onClick={hovered ? onPetClick : undefined}
            // Report only a spent *one-shot*. `slump` is finite on both of its branches,
            // but the hot-machine branch is a steady state (§10.4), so reporting it would
            // set `spent` to "slump" while `choice.oneShot` stays false — and the clearing
            // effect above only re-runs when `talking`, `activity` or `tone` changes, so the
            // stale suppress would hold while `activity === "error"` and swallow that error's
            // slump entrance. It clears through those guards, not by another one-shot playing.
            onAnimationEnd={() => {
              if (reaction && choice.name === reaction.name) setReaction(null);
              else if (choice.name === playing) setPlaying(null);
              else if (choice.name === "celebrate") setCelebrating(false);
              else if (choice.oneShot) setSpent(choice.name);
            }}
          />
          </div>
        </div>
      ) : null}
      {/* The message's own surface, and the only reason this wrapper exists in `out` (spec §9): it
          anchors above the pet's head while the room there can hold the message and at the window's
          bottom centre otherwise, so a message is neither lost to the latch nor pushed off the top
          edge by a pet standing high in the window. `headroom` is that room; the comparison is the
          bubble's, because only the bubble knows how tall the message is. */}
      <SpeechBubble headroom={headroom} />
    </div>
  );
}
