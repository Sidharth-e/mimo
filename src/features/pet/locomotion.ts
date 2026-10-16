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
