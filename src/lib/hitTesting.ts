import { setHitTesting } from "./tauri";

/**
 * The overlay window is click-through, and more than one thing on it wants to take clicks while the
 * cursor is over it (the speech bubble's close button, the pet). Click-through is one bit for the
 * whole window, so each of them claims it under its own name and the window accepts hits while any
 * claim is held. Without this, the pet releasing its claim would switch hit-testing off under a
 * hovered bubble, and the other way round.
 */
const owners = new Set<string>();
let applied = false;

export function claimHitTesting(owner: string, on: boolean): void {
  if (on) owners.add(owner);
  else owners.delete(owner);
  const want = owners.size > 0;
  if (want === applied) return;
  applied = want;
  void setHitTesting(want);
}

/** Test seam: forget every claim without touching the window. */
export function resetHitTestingClaims(): void {
  owners.clear();
  applied = false;
}
