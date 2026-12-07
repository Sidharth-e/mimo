import type { GridPoint } from "../../lib/schemas";
import type { Tone } from "../hud/tone";
import type { CursorMode } from "../assistant/store";
import { GRID_MAX, TRAVEL_EPSILON } from "./locomotion";

// One taste knob each, all in the pure module so `pnpm test` can cover the thresholds and
// nothing downstream has to invent a number. Values are spec §4-§8.
export const AWAY_AFTER_S = 15;
/** Away this long and a roaming pet stops where it is and naps. */
export const SLEEP_AFTER_S = 60;
/**
 * How long a pet woken by input stays where it slept, playing `wake`, before the away rule sends
 * it aside. Without it the pet left the instant the user moved, so nobody ever saw it asleep.
 */
export const WAKE_HOLD_MS = 1600;
export const EXPLICIT_HOLD_S = 10;
export const IDLE_POLL_MS = 1000;
export const PET_SPEED_PX_PER_S = 520;
export const MIN_LEG_MS = 120;
export const MAX_LEG_MS = 4000;
export const PANEL_FLIP_X = 600;
export const WANDER_Y = { min: 300, max: 980 };
export const MIN_LEG_GRID = 150;
export const DWELL_MIN_MS = 2000;
export const DWELL_MAX_MS = 6000;
export const EDGE_SPLIT_X = 500;
export const EXIT_SLACK_PX = 24;

export type Presence = "hidden" | "parked" | "halted" | "aside" | "roaming";
export type Side = "left" | "right";

export type PresenceInput = {
  cursorVisible: boolean;
  mode: CursorMode;
  busy: boolean;
  tone: Tone;
  reducedMotion: boolean;
  idleSeconds: number | null;
  explicitRequestMsAgo: number | null;
};

export function resolvePresence(input: PresenceInput): Presence {
  // The rows below are spec §4's precedence table, in its order, first match wins.
  if (!input.cursorVisible) return "hidden";
  // Unknown is not idle. An unreadable idle time is the common case on a platform with no
  // implementation, and it is also every launch's first render (`useInputIdle` is a query,
  // so its data is not there yet) — read as "just now", not as "gone", or the pet roams
  // around a working user by default.
  if (input.idleSeconds === null) return "parked";
  // An explicit follow or point is a request to *see* the pet there, so presence does not apply.
  if (input.mode !== "docked") return "parked";
  if (input.busy) return "parked";
  if (input.reducedMotion) return "parked";
  // Hot outranks away: the slump is the signal, and hiding it to be polite loses the point.
  if (input.tone === "hot") return "halted";
  // Do not delete this row. Summoning the pet is itself hardware input, so `idleSeconds`
  // resets on the hotkey: without the hold, `⌃⌥H` runs the pet in and row 8 immediately
  // runs it back out — and `⌃⌥H` is the only control there is (§4.1).
  if (
    input.explicitRequestMsAgo !== null &&
    input.explicitRequestMsAgo < EXPLICIT_HOLD_S * 1000
  ) {
    return "parked";
  }
  if (input.idleSeconds < AWAY_AFTER_S) return "aside";
  return "roaming";
}

/**
 * Does leaving `roaming` end a leg in flight where it stands? (spec §4.4, plus §4.3's hot case)
 *
 * **`Presence` cannot answer this, which is why the rule is a second function here.** `parked` is
 * four different rows of the table above — an unreadable idle time (2), an explicit follow or
 * point (3), a busy assistant (4) and a fresh explicit gesture (7) — and only two of them stop the
 * pet mid-walk. A predicate over the *value* would have to pick one answer for all four.
 *
 * It therefore walks the same rows over the same input object, in the same order, and returns at
 * the first match — the ordering is load-bearing and mirrors `resolvePresence`, so the two cannot
 * drift apart. "First match wins" is not the same question as "does any matching row cancel": a
 * reduced-motion pet on a hot machine is row 5's `parked`, and row 5 sits above row 6.
 *
 * The four rows that answer `false` while looking like omissions, each with the section that
 * explains it — do not "fix" any of them into a cancel:
 * - **row 1, `!cursorVisible` (§6.1)**: running off the edge is this row's own gesture. The leg it
 *   needs is the exit leg, and cancelling that instead freezes the pet mid-screen.
 * - **row 2, unknown idle**: the pet is going home at its ordinary walk; there is no glide to cut.
 * - **row 5, `reducedMotion` (§7.4)**: the pet never walks, so no leg can be in flight at all.
 * - **row 7, the explicit gesture (§7.5)**: `⌃⌥D` is "come here now", so the pet has to *walk*
 *   home. Cancelling on that row freezes it where it stands, which is the gesture deleted — and
 *   that is the trap here, because row 7 is `parked` exactly as rows 3 and 4 are. Its clause below
 *   returns what the fall-through would; see the note on it before reading it as a check.
 *
 * Rows 8 and 9 answer `false` for the same reason as row 1: the away rule's exit run and the
 * wander own their own legs.
 *
 * **This answers a question about a transition; the caller owns the gate.** It says "this arrival
 * ends a leg", not "there is a leg to end" — the caller still has to be leaving `roaming` with a
 * leg in flight for the cancel to mean anything.
 */
export function freezesLegOnLeave(input: PresenceInput): boolean {
  if (!input.cursorVisible) return false;
  if (input.idleSeconds === null) return false;
  if (input.mode !== "docked") return true;
  if (input.busy) return true;
  if (input.reducedMotion) return false;
  if (input.tone === "hot") return true;
  // Row 7, the explicit gesture (§7.5) — `false`, like rows 8 and 9 below it, so this clause
  // answers exactly what the fall-through would and **no test can pin it**. It is kept to *answer
  // row 7 in the ladder* above those two rows, so a row later added below cannot take the hold's
  // decision away (§7.5 needs the pet to walk home on `⌃⌥D`). Not load-bearing today: that reason
  // is the only one for keeping it.
  if (
    input.explicitRequestMsAgo !== null &&
    input.explicitRequestMsAgo < EXPLICIT_HOLD_S * 1000
  ) {
    return false;
  }
  // Rows 8 and 9: the away rule's exit run and wandering each own their own leg.
  return false;
}

export function exitSide(x: number): Side {
  return x < EDGE_SPLIT_X ? "left" : "right";
}

function clampGrid(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(GRID_MAX, Math.max(0, value));
}

// The clamp-safe span, in grid units, from the pet's own half width (spec §5.4). Ordering
// the two ends before clamping is what keeps a window narrower than the pet from inverting
// the box: the rig's own `clamp()` resolves such a case rather than failing, and so does this.
export function safeBoxX(windowWidth: number, halfWidthPx: number): { min: number; max: number } {
  const half = (halfWidthPx / windowWidth) * GRID_MAX;
  const min = Math.min(half, GRID_MAX - half);
  const max = Math.max(half, GRID_MAX - half);
  return { min: clampGrid(min), max: clampGrid(max) };
}

function draw(box: { min: number; max: number }, random: () => number): GridPoint {
  return {
    x: box.min + random() * (box.max - box.min),
    y: WANDER_Y.min + random() * (WANDER_Y.max - WANDER_Y.min),
  };
}

export function wanderTarget(
  from: GridPoint,
  args: { windowWidth: number; halfWidthPx: number; random: () => number },
): GridPoint {
  const box = safeBoxX(args.windowWidth, args.halfWidthPx);
  const first = draw(box, args.random);
  if (Math.hypot(first.x - from.x, first.y - from.y) >= MIN_LEG_GRID) return first;

  // The resample is once and only once. The rejection is a bias against fidgeting, not an
  // invariant, and an unbounded loop is how a narrow window hangs the hook.
  return draw(box, args.random);
}

// The one function here that returns a coordinate outside 0-GRID_MAX: the exit leg is a
// walk whose target is off the window, so the pet's box clears the edge by half its width
// plus a slack. `y` is carried through because the pet leaves sideways, never vertically.
export function exitPoint(
  side: Side,
  from: GridPoint,
  args: { windowWidth: number; halfWidthPx: number },
): GridPoint {
  const clearance = ((args.halfWidthPx + EXIT_SLACK_PX) / args.windowWidth) * GRID_MAX;
  return { x: side === "left" ? -clearance : GRID_MAX + clearance, y: from.y };
}

export function legDurationMs(from: GridPoint, to: GridPoint, windowWidth: number): number {
  const distancePx = (Math.abs(to.x - from.x) / GRID_MAX) * windowWidth;
  const durationMs = (distancePx / PET_SPEED_PX_PER_S) * 1000;
  // A zero-length leg — and an unreadable window width, which divides the same way — still
  // needs a duration, or the rig has none to play `run` for.
  if (!Number.isFinite(durationMs) || durationMs <= 0) return MIN_LEG_MS;
  return Math.min(MAX_LEG_MS, Math.max(MIN_LEG_MS, durationMs));
}

export function facingFor(
  from: GridPoint,
  to: GridPoint,
  previous: boolean,
  deadBand: number = TRAVEL_EPSILON,
): boolean {
  const delta = to.x - from.x;
  // A jitter of a few grid units must not strobe the mirror; a genuine reversal still flips.
  if (Math.abs(delta) <= deadBand) return previous;
  return delta < 0;
}

export function resolvePanelSide(
  renderedX: number,
  travelling: boolean,
  previousSide: boolean,
): boolean {
  // Settled, the pet *is* at its target, so the target is the rendered position. Mid-leg the target is
  // not, and holding the previous side is only conditionally right: it is safe while the pet is in the
  // middle of the window, where both sides fit (x between 253 and 747 grid at W = 1280 for a 240px panel
  // plus its margin), but on the tail of a leg that ends near an edge the held side is the wrong one and
  // the panel hangs past that edge — entirely off screen in the final frames of a full crossing — until
  // the leg settles. Bounded and recorded rather than fixed (spec §14, the third departure); no side rule
  // computable here avoids it, because the only rule that does is a flip timed to a painted position TS
  // cannot read, and clamping the panel into the window would put it over the pet.
  return travelling ? previousSide : renderedX > PANEL_FLIP_X;
}
