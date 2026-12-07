import { useEffect, useRef, useState } from "react";
import type { GridPoint } from "../../lib/schemas";

const TICK_MS = 40;

/**
 * `point` as it was `delayMs` ago, so a following pet trails the cursor instead of sitting on it.
 *
 * It keeps ticking while enabled rather than only re-rendering when `point` changes: when the cursor
 * stops, the source stops changing, and without a tick the trailing point would freeze `delayMs`
 * short of it. `null` while disabled or before the first reading.
 */
export function useTrailingPoint(
  point: GridPoint | null,
  delayMs: number,
  enabled: boolean,
): GridPoint | null {
  const history = useRef<{ at: number; point: GridPoint }[]>([]);
  const [trailing, setTrailing] = useState<GridPoint | null>(null);

  const latest = useRef(point);
  latest.current = point;

  useEffect(() => {
    if (!enabled) {
      history.current = [];
      setTrailing(null);
      return;
    }
    const id = window.setInterval(() => {
      const now = Date.now();
      const current = latest.current;
      if (current) {
        const last = history.current[history.current.length - 1];
        if (!last || last.point.x !== current.x || last.point.y !== current.y) {
          history.current.push({ at: now, point: current });
        }
      }
      const next = trailingAt(history.current, now - delayMs);
      // Drop everything older than the sample in use; it can never be chosen again.
      const keepFrom = history.current.findIndex((h) => h.point === next);
      if (keepFrom > 0) history.current = history.current.slice(keepFrom);
      setTrailing((prev) =>
        prev && next && prev.x === next.x && prev.y === next.y ? prev : next,
      );
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [enabled, delayMs]);

  return trailing;
}

/** The newest sample at or before `cutoff`, else the oldest one there is (a pet just summoned). */
export function trailingAt(
  history: readonly { at: number; point: GridPoint }[],
  cutoff: number,
): GridPoint | null {
  if (history.length === 0) return null;
  let chosen = history[0].point;
  for (const h of history) {
    if (h.at > cutoff) break;
    chosen = h.point;
  }
  return chosen;
}
