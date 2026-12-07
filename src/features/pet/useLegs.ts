import { useCallback, useLayoutEffect, useState } from "react";
import type { GridPoint } from "../../lib/schemas";
import { facingFor, legDurationMs } from "./presence";

export type Legs = {
  travelling: boolean;
  durationMs: number;
  facesLeft: boolean;
  target: GridPoint;
  /**
   * The point the **next** leg will measure from, in the same sense `durationMs` and `facesLeft`
   * measure from it: `frozen ?? armedFor` — the re-anchor point after a cancel, the target the leg
   * in flight was armed for otherwise.
   *
   * It is exposed because the caller has a second thing that has to agree with this one down to the
   * millisecond: §6.2's phase timer, which culls the pet at the end of the exit run. A timer armed
   * from any other point — the pet's last *destination* while present, say, which is not this value
   * once a run has begun — is armed for a distance the run is not walking, and then the rig is
   * unmounted with the pet still on screen (§6.1's symptom). Armed from this, the timer's duration
   * and the run's declared duration are the same arithmetic on the same two points.
   *
   * **It is a target, not the painted position**, and that is the whole of its residual: the pet
   * interrupted mid-leg is somewhere between this point and `target`, so a leg that starts on that
   * interruption can be a little fast or a little slow. The alternative is a DOM read per leg, and
   * this is the value `durationMs` is already computed from — so caller and run agree even when
   * both are approximate, which is the property that matters.
   */
  origin: GridPoint;
  cancel: () => void;
};

/**
 * One leg: the walk the pet is on, and everything about it that outlives a render.
 */
type Leg = {
  /**
   * The `target` prop this leg was computed for. It does two jobs: it is the leg-change detector
   * (a new prop target against it is a new leg), and it is the anchor the *next* leg measures
   * from — unless a cancel moved the pet off it, which is what `frozen` holds.
   */
  armedFor: GridPoint;
  durationMs: number;
  facesLeft: boolean;
  travelling: boolean;
  /** The preference this leg was computed under, so a mid-leg flip re-derives it. */
  reduced: boolean;
};

/**
 * The pet's walk, as a leg rather than a render flag (spec §5).
 *
 * The thing this replaces compared `target` against the previous target, and the previous target
 * was written by a post-render effect — so "travelling" was true for exactly one render per
 * target change. Under a continuously moving pointer that is one frame of `run` followed by a
 * glide with `idle` on, and a wander target would make a multi-second cross-screen slide look
 * like this: an idle pet sliding across the desktop. A leg is a **timer** instead: the pet is
 * travelling from the instant its target changes until the walk it started has had time to
 * finish, and the duration comes from the distance at one speed (`PET_SPEED_PX_PER_S`).
 *
 * `target` is the target the rig should move to — the frozen point after a `cancel()`, the given
 * target otherwise. Everything else about where the pet *should* be (presence, wander, the exit)
 * belongs to the caller: this hook only knows about legs.
 */
export function useLegs(
  target: GridPoint,
  opts: {
    reducedMotion: boolean;
    measure: () => GridPoint | null;
    /**
     * Caps a leg's duration. Following the cursor re-targets the pet every poll, so a leg there is a
     * step of a continuous chase, not a walk: at walking speed each step restarts behind the cursor
     * and the pet trails it. Unset, legs run at `PET_SPEED_PX_PER_S`.
     */
    maxLegMs?: number;
    /** Grid units of sideways travel that may not flip the mirror (`facingFor`'s dead band). */
    facingDeadBand?: number;
  },
): Legs {
  const { reducedMotion, measure, maxLegMs, facingDeadBand } = opts;

  const [leg, setLeg] = useState<Leg>(() => ({
    armedFor: target,
    durationMs: 0,
    facesLeft: false,
    travelling: false,
    reduced: reducedMotion,
  }));
  const [frozen, setFrozen] = useState<GridPoint | null>(null);

  // Read in the render, which is also where the leg that uses it is derived. Both halves of that
  // matter. A leg's position and its duration have to reach the DOM in the *same* commit: if they
  // land in two — a duration held in state and written from an effect, with a commit between the
  // two — then a style-committing read (`getBoundingClientRect()`, `getComputedStyle`) inside
  // that gap settles the new position at the *previous* leg's duration, and a running transition
  // does not retarget when `transition-duration` changes. On the first leg, whose `durationMs` is
  // 0, that is a teleport to the target with the run pose held for the whole leg; on later ones,
  // a leg run at its predecessor's speed. Measured in headless Chrome on the same writes: with a
  // `getBoundingClientRect()` between them the box jumped with no transition at all; with no read
  // between them, or with only a `window.innerWidth` read, it animated at the new duration.
  // Deriving the leg here removes the gap rather than the read, so no read of any kind — this one
  // included, whatever an engine makes of it, and in whichever engine — can land inside it. A read
  // here can still force a style resolution, but it is a read *before* the commit: what it settles
  // is the previous commit's state, and by induction that state is whole too, down to the mount,
  // which has no leg at all. (`window.innerWidth` is on the canonical forced-layout lists, and the
  // engine that ships here is WebKit, which a headless run cannot measure; the argument does not
  // have to be settled, because there is no gap for it to be read in.)
  // The window is sized to the primary monitor and `tauri.conf.json` marks it `resizable: false`,
  // so this read is stable for the life of a leg; a resize is picked up by the next one.
  const windowWidth = window.innerWidth;

  // The leg is derived during the render — React's "adjusting state when a prop changes" pattern —
  // which is what puts the position, the duration, the pose and the facing in one commit. React
  // re-renders this component immediately, before committing anything, and the guard falls false
  // on that second pass, so it cannot loop. Nothing here reads the DOM, so the second pass costs
  // one render and no style resolution.
  if (leg.armedFor.x !== target.x || leg.armedFor.y !== target.y) {
    // `frozen` outranks the last target: after a cancel the pet never reached it, so the walk
    // that is starting now has to measure from where it actually stands. This is the whole of
    // §4.4's re-anchor — the frozen point and the anchor are the same value.
    const from = frozen ?? leg.armedFor;
    const walked = legDurationMs(from, target, windowWidth);
    const ms = maxLegMs === undefined ? walked : Math.min(walked, maxLegMs);
    setLeg({
      armedFor: target,
      // §7.4: a reduced-motion user's pet never walks. It jumps — `durationMs` 0, `travelling`
      // false, no timer. `facesLeft` is still computed: the mirror is not motion.
      durationMs: reducedMotion ? 0 : ms,
      facesLeft: facingFor(from, target, leg.facesLeft, facingDeadBand),
      travelling: !reducedMotion,
      reduced: reducedMotion,
    });
    // A leg consumes the freeze. It is cleared here rather than in the effect that arms the timer
    // so that the target the rig moves to and the anchor the next leg measures from become true
    // in the same commit.
    setFrozen(null);
  } else if (leg.reduced !== reducedMotion) {
    // The preference moved with the target at rest — a mid-leg flip, which `mode`'s pin to
    // `docked` makes reachable (a docked pet's target is home, so nothing about it changes when
    // the preference does). The leg has to end here: `globals.css` has already snapped the pet to
    // its target with `transition: none`, and leaving the timer armed would hold `run` on a pet
    // that is standing still until it fired, up to `MAX_LEG_MS` later.
    setLeg({ ...leg, durationMs: 0, travelling: false, reduced: reducedMotion });
  }

  // The leg's timer, and the hook's only one. The effect that armed it owns it, so React clears
  // it on the commit that changes the leg — a new target, a cancel, the preference — and on
  // unmount, with no ref to keep in step. A callback that has already fired cannot outlive its
  // leg: the next commit's cleanup clears a fired id harmlessly, and the update below bails out
  // if the leg has moved on. `durationMs` is never 0 while `travelling` is true, so no leg is
  // armed with an instant timer.
  useLayoutEffect(() => {
    if (!leg.travelling) return;
    const id = window.setTimeout(() => {
      setLeg((l) => (l.travelling ? { ...l, travelling: false } : l));
    }, leg.durationMs);
    return () => window.clearTimeout(id);
  }, [leg]);

  /**
   * Stop where the pet stands, and make the next leg start from the truth (spec §4.4).
   *
   * Called when presence leaves `roaming` while a leg is in flight — a tool starts running, or a
   * confirmation arrives, mid-walk. Dropping the target alone would leave the pet gliding with
   * the `working` pose on, so the leg ends here instead. That needs the one DOM read in this
   * design: `armedFor` is the last *target*, which after a cancel is somewhere the pet never
   * reached, and the next leg would walk from it at the wrong speed — and, on a reversal, in the
   * wrong direction. One synchronous read at a rare event, and no position tracking anywhere
   * else. `armedFor` is deliberately left alone: it stays the target the leg was walking to, so
   * the render guard does not read the freeze as a new leg and walk the pet on to it.
   *
   * A `null` from `measure` (no rig mounted, no layout) is a no-op rather than a throw: there is
   * nothing to re-anchor to, and a `NaN` in the anchor would poison every later leg.
   */
  const cancel = useCallback(() => {
    const p = measure();
    if (!p) return;
    setLeg((l) => ({ ...l, travelling: false }));
    setFrozen(p);
  }, [measure]);

  // The origin the *next* leg would measure from, read during the render rather than stored: it is
  // exactly the `from` the guard above computes at the moment it arms one, so a caller that has to
  // size something to a run in flight (the phase timer) can read the same two points the run will.
  // Held in the leg state's own terms — `frozen` and `armedFor` — so it moves when they move and at
  // no other time, which is what makes it stable for the whole of a run: `armedFor` is only written
  // by an arm, and during a run the target does not change.
  const origin = frozen ?? leg.armedFor;

  return {
    travelling: leg.travelling,
    durationMs: leg.durationMs,
    facesLeft: leg.facesLeft,
    target: frozen ?? target,
    origin,
    cancel,
  };
}
