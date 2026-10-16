import { useEffect, useRef, useState } from "react";
import type { GridPoint } from "../../lib/schemas";
import { HOME_POINT } from "../assistant/store";
import { DWELL_MAX_MS, DWELL_MIN_MS, legDurationMs, wanderTarget } from "./presence";

/**
 * Where the pet is walking while it roams, or `null` while it is not (spec §7.1-§7.2).
 *
 * A roam step is two timers, chained: the walk to the target just drawn — timed by the same pure
 * `legDurationMs` the rig's transition is timed by — and then the beat it stands still for, timed
 * from the *end* of that walk so the pet is never asked to dwell and walk at once. When the dwell
 * ends, the next target is measured from the last one, so the pet never fidgets on the spot;
 * `wanderTarget` itself rejects a hop shorter than `MIN_LEG_GRID` once.
 *
 * `active` is the whole of the hook's memory. It is `presence === "roaming"`, and leaving roaming
 * clears both timers and the target, so a later activation draws a *fresh* target from home
 * rather than resuming one that is stale by however long the pet was parked. That is also what
 * makes `⌃⌥D` read as "come here now" rather than "stop roaming forever": the dock stamps
 * `requestedAt`, the hold parks the pet at `HOME_POINT`, and the first render after the hold
 * expires is a fresh draw (§7.5).
 *
 * **`legDurationMs` is called here *and* in `useLegs`, and that duplication is deliberate.** The
 * dwell has to know how long the walk it has just asked for will take, and the alternative is to
 * feed `useLegs`' `travelling` back in as an input — this hook hands that leg its target, so the
 * two would become mutually dependent. The duplication is one call to a tested pure function, and
 * `useLegs` stays the only thing that decides whether the pet is *travelling*.
 */
export function useWander(
  active: boolean,
  opts: { halfWidthPx: number; random?: () => number },
): GridPoint | null {
  const { halfWidthPx, random = Math.random } = opts;
  const [target, setTarget] = useState<GridPoint | null>(null);

  // Where the next target is measured from: home to begin with, because a parked pet *is* at
  // home (presence rows 2-5), and then each target as it is drawn.
  const from = useRef<GridPoint>(HOME_POINT);
  const legTimer = useRef<number | null>(null);
  const dwellTimer = useRef<number | null>(null);

  useEffect(() => {
    // Both timers, whichever of the two is pending, and on every path: a chained `setTimeout`
    // that outlived the roam would draw a target for a pet that has stopped, and on unmount it
    // would write state into a component that is gone.
    const clearTimers = () => {
      if (legTimer.current !== null) {
        window.clearTimeout(legTimer.current);
        legTimer.current = null;
      }
      if (dwellTimer.current !== null) {
        window.clearTimeout(dwellTimer.current);
        dwellTimer.current = null;
      }
    };

    if (!active) {
      clearTimers();
      from.current = HOME_POINT;
      setTarget(null);
      return clearTimers;
    }

    const draw = (start: GridPoint): void => {
      const next = wanderTarget(start, {
        windowWidth: window.innerWidth,
        halfWidthPx,
        random,
      });
      from.current = next;
      setTarget(next);
      // The leg, and then the dwell. The window width is read where the leg is drawn rather than
      // held in state, the same as `useLegs`: it is stable for the life of a leg and a resize is
      // picked up by the next one.
      legTimer.current = window.setTimeout(() => {
        legTimer.current = null;
        dwellTimer.current = window.setTimeout(() => {
          dwellTimer.current = null;
          draw(from.current);
        }, DWELL_MIN_MS + random() * (DWELL_MAX_MS - DWELL_MIN_MS));
      }, legDurationMs(start, next, window.innerWidth));
    };

    // Immediate on activation, not one dwell later: the pet walks *in* to its first target
    // instead of standing at home for a beat first.
    draw(HOME_POINT);

    return clearTimers;
  }, [active, halfWidthPx, random]);

  return target;
}
