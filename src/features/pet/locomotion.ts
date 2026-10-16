import { HOME_POINT, type CursorMode } from "../assistant/store";
import type { GridPoint } from "../../lib/schemas";

// Both of these are imported by `presence.ts` (`facingFor`'s dead band, and the clamp), so
// they are exports to keep rather than constants to fold in here.
export const TRAVEL_EPSILON = 4;
export const GRID_MAX = 1000;

export type Locomotion = {
  target: GridPoint;
};

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(GRID_MAX, Math.max(0, value));
}

export function clampPoint(point: GridPoint): GridPoint {
  return { x: clampAxis(point.x), y: clampAxis(point.y) };
}

// Where the pet *should* be, from the assistant's own state and nothing else — no memory of
// where it was. How far it has got, how long that takes and which way it faces are the leg's
// business now (`useLegs`), so this stays a pure mapping of mode → coordinate.
export function resolveLocomotion(args: {
  mode: CursorMode;
  pointer: GridPoint | null;
  liveCursor: GridPoint | null;
  home?: GridPoint;
}): Locomotion {
  const home = args.home ?? HOME_POINT;

  const raw =
    args.mode === "pinned" && args.pointer
      ? args.pointer
      : args.mode === "following" && args.liveCursor
        ? args.liveCursor
        : home;

  return { target: clampPoint(raw) };
}
