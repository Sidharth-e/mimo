import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GridPoint } from "../../lib/schemas";
import { facingFor, legDurationMs } from "./presence";

export type Legs = {
  travelling: boolean;
  durationMs: number;
  facesLeft: boolean;
  target: GridPoint;
  cancel: () => void;
};

/**
 * The pet's walk, as a leg rather than a render flag (spec §5).
 *
 * The thing this replaces compared `target` against the previous target, and the previous
 * target was written by a post-render effect — so "travelling" was true for exactly one render
 * per target change. Under a continuously moving pointer that is one frame of `run` followed by
 * a glide with `idle` on, and a wander target would make a multi-second cross-screen slide look
 * like this: an idle pet sliding across the desktop. A leg is a **timer** instead: the pet is
 * travelling from the instant its target changes until the walk it started has had time to
 * finish, and the duration comes from the distance at one speed (`PET_SPEED_PX_PER_S`).
 *
 * `target` is the target the rig should move to — the frozen point after a `cancel()`, the
 * given target otherwise. Everything else about where the pet *should* be (presence, wander,
 * the exit) belongs to the caller: this hook only knows about legs.
 */
export function useLegs(
  target: GridPoint,
  opts: { reducedMotion: boolean; measure: () => GridPoint | null },
): Legs {
  const { reducedMotion, measure } = opts;

  const [travelling, setTravelling] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [facesLeft, setFacesLeft] = useState(false);
  const [frozen, setFrozen] = useState<GridPoint | null>(null);

  // `previousTarget` is the previous target, updated on every target change — deliberately not
  // a "last settled position". Under a settled-position rule a continuously moving pointer
  // means the arrival timer is always still in the future, so the anchor never advances, the
  // measured distance grows without bound and every duration pins at `MAX_LEG_MS`: a pet
  // trailing seconds behind the cursor, which is the opposite of what a leg is for (spec §5.2).
  // `previousFacing` carries the mirror across a leg so a jitter cannot strobe it.
  // Refs, not state: both are read by the next leg and rendered by nobody, so advancing them
  // must not cost a render. They are written only in effects, which run once per commit rather
  // than once per render call, so a render React discards cannot move the anchor.
  const previousTarget = useRef(target);
  const previousFacing = useRef(false);
  const legTimer = useRef<number | null>(null);

  // Read here, in the render, and *not* in the layout effect that arms the leg: the leg's whole
  // path — this read, the arithmetic, the timer, the state writes — must contain no layout read
  // between the commit that writes `--x` and the flush that writes its duration. A
  // style-committing read inside that window (`getBoundingClientRect()` is the one that measured
  // badly) settles the new position at the *previous* leg's duration, and a running transition
  // does not retarget when `transition-duration` changes — so on the first leg, whose `durationMs`
  // is still 0, the pet teleports to its target and then holds the run pose for the whole leg, and
  // on every later one it runs at its predecessor's speed. That is §5.1, the bug this task exists
  // to remove. `window.innerWidth` measured inert in that window in Chrome, but it is on the
  // canonical forced-layout lists and the engine that ships here is WebKit, which a headless run
  // cannot measure; hoisted, the read cannot be in the window whichever engine is right.
  // Read at the moment the leg is computed, not passed down as a prop: the window is sized to the
  // primary monitor and `tauri.conf.json` marks it `resizable: false`, so it is stable for the
  // life of a leg and a resize is picked up by the next one.
  const windowWidth = window.innerWidth;

  // A layout effect, not a passive one, so the duration reaches the DOM in the same paint as the
  // position it times — with nothing read in here that could settle that paint early (above).
  // Effects run per **commit**, so "the render where the target changed" is really "the commit
  // where the target changed"; the values still land before the paint that starts the leg.
  //
  // Deliberately no cleanup here. The pending timer is cleared below, and a cleanup would also run
  // for a reason that is not a new leg — `reducedMotion` flipping mid-leg — leaving `travelling`
  // true with nothing left to clear it. The unmount clear is its own effect; on StrictMode's mount
  // remount this body runs twice and the second pass takes the same branch, so nothing is armed
  // twice.
  useLayoutEffect(() => {
    const from = previousTarget.current;
    previousTarget.current = target;
    const changed = from.x !== target.x || from.y !== target.y;

    // Two things end a leg: a new target, or the preference arriving mid-leg. Both unwind the
    // same way, so the one case with neither — an unchanged target on an unchanged preference,
    // which is every render of a standing pet — leaves before touching anything.
    if (!changed && !reducedMotion) return;

    // A leg in flight is simply replaced: the browser restarts the transition from the value it
    // has actually computed, so CSS needs no help being interrupted (spec §5.2).
    if (legTimer.current !== null) {
      window.clearTimeout(legTimer.current);
      legTimer.current = null;
    }

    // Facing and the freeze follow the *target*, so only a target change moves them. A preference
    // flip alone must not drop the frozen point a cancel just re-anchored.
    if (changed) {
      const nextFacing = facingFor(from, target, previousFacing.current);
      previousFacing.current = nextFacing;
      setFacesLeft(nextFacing);
      setFrozen(null);
    }

    if (reducedMotion) {
      // §7.4: a reduced-motion user's pet never walks. It jumps — no timer, `travelling` false,
      // and `durationMs` 0 so the rig's own style agrees with `globals.css`'s forced
      // `transition: none`. `facesLeft` above is still computed: the mirror is not motion.
      // This branch is reached on a preference flip with the target unchanged, and it has to be:
      // the alternative is a leg left in flight, whose pet `transition: none` has already snapped
      // to its target — standing still, holding `run`, for up to the rest of the leg.
      setDurationMs(0);
      setTravelling(false);
      return;
    }

    const ms = legDurationMs(from, target, windowWidth);
    setDurationMs(ms);
    setTravelling(true);
    // The only timer this hook owns, so the only one that can go stale: it is cleared by the
    // next leg, by a cancel, and on unmount. A timer that has already fired cannot outlive the
    // leg that armed it — its callback nulls the ref it was stored in on the way out.
    legTimer.current = window.setTimeout(() => {
      legTimer.current = null;
      setTravelling(false);
    }, ms);
  }, [target.x, target.y, reducedMotion]);

  useEffect(() => {
    return () => {
      if (legTimer.current !== null) {
        window.clearTimeout(legTimer.current);
        legTimer.current = null;
      }
    };
  }, []);

  /**
   * Stop where the pet stands, and make the next leg start from the truth (spec §4.4).
   *
   * Called when presence leaves `roaming` while a leg is in flight — a tool starts running, or
   * a confirmation arrives, mid-walk. Dropping the target alone would leave the pet gliding
   * with the `working` pose on, so the leg ends here instead. That needs the one DOM read in
   * this design: `previousTarget` is the last *target*, which after a cancel is somewhere the
   * pet never reached, and the next leg would walk from it at the wrong speed — and, on a
   * reversal, in the wrong direction. One synchronous read at a rare event, and no position
   * tracking anywhere else.
   *
   * A `null` from `measure` (no rig mounted, no layout) is a no-op rather than a throw: there
   * is nothing to re-anchor to, and a `NaN` in the anchor would poison every later leg.
   */
  const cancel = useCallback(() => {
    const p = measure();
    if (!p) return;

    if (legTimer.current !== null) {
      window.clearTimeout(legTimer.current);
      legTimer.current = null;
    }
    previousTarget.current = p;
    setTravelling(false);
    setFrozen(p);
  }, [measure]);

  return { travelling, durationMs, facesLeft, target: frozen ?? target, cancel };
}
