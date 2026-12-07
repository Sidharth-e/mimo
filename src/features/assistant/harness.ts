// Pure decision logic for the agent loop, ported from roso's `engine.rs`. Nothing here talks to
// the model, the screen or the store, so every rule is unit-tested in `harness.test.ts`.

import type { GridPoint } from "../../lib/schemas";

// ---------------------------------------------------------------------------------------------
// Repetition — roso's `detect_repetition_level` / `detect_progressing_cycle_abort`.
// ---------------------------------------------------------------------------------------------

export type RepetitionLevel = "none" | "warn" | "abort";

/**
 * How stuck the next turn looks, from the signatures of the turns before it. A direct repeat
 * warns at once and aborts on the fourth identical turn; an A-B-A-B oscillation warns on its
 * first return and aborts once it has gone round twice.
 */
export function detectRepetitionLevel(history: string[], next: string): RepetitionLevel {
  const trailingSame = countTrailing(history, next);
  if (trailingSame >= 3) return "abort";
  if (trailingSame >= 1) return "warn";

  const n = history.length;
  if (n >= 5) {
    const a = history[n - 5];
    const b = history[n - 4];
    if (a !== b && history[n - 3] === a && history[n - 2] === b && history[n - 1] === a && next === b) {
      return "abort";
    }
  }
  if (n >= 3) {
    const a = history[n - 3];
    const b = history[n - 2];
    if (a !== b && history[n - 1] === a && next === b) return "warn";
  }
  return "none";
}

/**
 * For turns made only of naturally repeatable actions (scrolling, waiting, arrow keys…) a repeat
 * is usually progress, so only a much longer streak or cycle counts as stuck.
 */
export function detectProgressingCycleAbort(history: string[], next: string): boolean {
  if (countTrailing(history, next) >= 6) return true;
  const n = history.length;
  if (n >= 7) {
    const a = history[n - 7];
    const b = history[n - 6];
    if (
      a !== b &&
      history[n - 5] === a &&
      history[n - 4] === b &&
      history[n - 3] === a &&
      history[n - 2] === b &&
      history[n - 1] === a &&
      next === b
    ) {
      return true;
    }
  }
  return false;
}

function countTrailing(history: string[], value: string): number {
  let count = 0;
  for (let i = history.length - 1; i >= 0 && history[i] === value; i -= 1) count += 1;
  return count;
}

const REPEATABLE_KEYS = new Set([
  "up",
  "down",
  "left",
  "right",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "pageup",
  "page_up",
  "pgup",
  "pagedown",
  "page_down",
  "pgdn",
  "space",
  "tab",
  "backspace",
  "delete",
  "del",
]);

export type ToolCallLike = { function: { name: string; arguments: Record<string, unknown> } };

export function isNaturallyRepeatableCall(call: ToolCallLike): boolean {
  const { name, arguments: args } = call.function;
  if (name === "scroll" || name === "wait" || name === "drag" || name === "zoom_screen") return true;
  if (name === "press_keys" && typeof args.keys === "string") {
    return REPEATABLE_KEYS.has(args.keys.trim().toLowerCase());
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Duplicate URL guard — roso's `is_duplicate_url_action`.
// ---------------------------------------------------------------------------------------------

export function normalizeUrlForDedup(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

function bareUrl(normalized: string): string {
  return normalized.replace(/^https?:\/\//, "");
}

/**
 * True when `call` would reopen the URL just opened: the same `open_url` again, or typing or
 * pasting that URL into the address bar right after `open_url` already loaded it.
 */
export function isDuplicateUrlCall(
  call: ToolCallLike,
  lastOpenedUrl: string | null,
  lastActionWasOpenUrl: boolean,
): boolean {
  if (!lastOpenedUrl) return false;
  const { name, arguments: args } = call.function;
  if (name === "open_url" && typeof args.url === "string") {
    return bareUrl(normalizeUrlForDedup(args.url)) === bareUrl(lastOpenedUrl);
  }
  if ((name === "type_text" || name === "paste_text") && lastActionWasOpenUrl) {
    if (typeof args.text !== "string") return false;
    const typed = bareUrl(normalizeUrlForDedup(args.text));
    const previous = bareUrl(lastOpenedUrl);
    return typed.length > 0 && (typed === previous || typed.includes(previous));
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Plan — roso's planner checklist and done gate.
// ---------------------------------------------------------------------------------------------

export type PlanStepStatus = "pending" | "active" | "done" | "skipped";
export type PlanStep = { title: string; status: PlanStepStatus; evidence?: string };

export const MAX_PLAN_STEPS = 8;

/** The checklist from the planner's raw step titles; the first step starts active. */
export function createPlan(titles: string[]): PlanStep[] {
  return titles
    .map((title) => title.trim())
    .filter((title) => title.length > 0)
    .slice(0, MAX_PLAN_STEPS)
    .map((title, index) => ({ title: title.slice(0, 120), status: index === 0 ? "active" : "pending" }));
}

/**
 * Marks step `index` (0-based) done or skipped and activates the first unfinished step after
 * it. Out-of-range indices leave the plan unchanged.
 */
export function completePlanStep(
  plan: PlanStep[],
  index: number,
  status: "done" | "skipped",
  evidence?: string,
): PlanStep[] {
  if (!Number.isInteger(index) || index < 0 || index >= plan.length) return plan;
  const next = plan.map((step, i) =>
    i === index ? { ...step, status, evidence: evidence?.slice(0, 160) } : step,
  );
  return activateFirstOpen(next);
}

function activateFirstOpen(plan: PlanStep[]): PlanStep[] {
  const firstOpen = plan.findIndex((step) => step.status === "pending" || step.status === "active");
  return plan.map((step, i) => {
    if (step.status === "done" || step.status === "skipped") return step;
    return { ...step, status: i === firstOpen ? "active" : "pending" };
  });
}

export function openPlanSteps(plan: PlanStep[]): number[] {
  return plan.flatMap((step, i) => (step.status === "pending" || step.status === "active" ? [i] : []));
}

/** The plan as the actor sees it every turn, e.g. `[x] 1. Open Safari` / `[>] 2. Search…`. */
export function formatPlanForActor(plan: PlanStep[]): string {
  if (plan.length === 0) return "";
  const lines = plan.map((step, i) => {
    const mark =
      step.status === "done" ? "[x]" : step.status === "skipped" ? "[-]" : step.status === "active" ? "[>]" : "[ ]";
    return `${mark} ${i + 1}. ${step.title}`;
  });
  return `Plan (call complete_step with the step number once a step is verified on screen):\n${lines.join("\n")}`;
}

export type DoneGate = "accept" | "reject";

/**
 * Whether a final answer may end the run. A run that acted on the computer and still has
 * unverified plan steps is sent back once with a fresh screenshot; the second claim is trusted,
 * so a stale plan can never trap the agent.
 */
export function doneGate(args: {
  plan: PlanStep[];
  actedOnComputer: boolean;
  alreadyRejected: boolean;
}): DoneGate {
  if (args.alreadyRejected || !args.actedOnComputer) return "accept";
  return openPlanSteps(args.plan).length > 0 ? "reject" : "accept";
}

/**
 * Whether a goal is worth a planning round-trip. Questions and one-action commands go straight
 * to the actor (roso's "simple task uses the goal as the plan" fast path).
 */
export function needsPlanner(goal: string): boolean {
  const text = goal.trim();
  if (text.length < 24) return false;
  if (/^(what|who|why|how|when|where|which|is|are|can|does|do|explain|tell me)\b/i.test(text) && !/\b(and then|then|after that)\b/i.test(text)) {
    return false;
  }
  const words = text.split(/\s+/).length;
  const multiStep = /\b(and|then|after|before|finally|also|,)\b|,/i.test(text);
  return words >= 8 || multiStep;
}

/** Pulls step titles out of a planner reply: JSON `{"steps": [...]}` or a numbered list. */
export function parsePlannerReply(content: string): string[] {
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed: unknown = JSON.parse(jsonMatch[0]);
      if (parsed && typeof parsed === "object" && Array.isArray((parsed as { steps?: unknown }).steps)) {
        return (parsed as { steps: unknown[] }).steps
          .map((step) =>
            typeof step === "string"
              ? step
              : step && typeof step === "object" && typeof (step as { title?: unknown }).title === "string"
                ? (step as { title: string }).title
                : "",
          )
          .filter((step) => step.trim().length > 0);
      }
    } catch {
      // fall through to the list parser
    }
  }
  return content
    .split("\n")
    .map((line) => line.match(/^\s*(?:\d+[.)]|[-*])\s+(.+)$/)?.[1] ?? "")
    .filter((line) => line.trim().length > 0);
}

// ---------------------------------------------------------------------------------------------
// Cursor vocabulary — roso's `action_badge_text` / `verbFor`.
// ---------------------------------------------------------------------------------------------

export type CursorTone = "primary" | "success" | "error" | "warning";

export function actionVerb(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "click": {
      const count = typeof args.clicks === "number" ? args.clicks : args.double ? 2 : 1;
      if (count === 3) return "Triple-clicking";
      if (count === 2) return "Double-clicking";
      if (args.button === "right") return "Right-clicking";
      return "Clicking";
    }
    case "click_element":
      return "Clicking";
    case "find_on_screen":
      return "Searching";
    case "window_control":
      return "Arranging window";
    case "move_mouse":
      return "Hovering";
    case "drag":
      return "Dragging";
    case "type_text":
      return "Typing";
    case "paste_text":
      return "Pasting";
    case "press_keys":
      return "Pressing keys";
    case "scroll":
      return "Scrolling";
    case "open_app":
      return "Opening app";
    case "open_url":
      return "Opening link";
    case "wait":
      return "Waiting";
    case "zoom_screen":
      return "Inspecting";
    case "look_at_screen":
      return "Looking";
    case "read_clipboard":
      return "Reading clipboard";
    case "point_at":
      return "Pointing";
    default:
      return "Working";
  }
}

// ---------------------------------------------------------------------------------------------
// Pet sideline — where the pet waits while the AI cursor does the work.
// ---------------------------------------------------------------------------------------------

export type Side = "left" | "right";

/** The pet's feet in each bottom corner; `Pet`'s clamp keeps the whole sprite on screen. */
export const SIDELINE: Record<Side, GridPoint> = {
  right: { x: 965, y: 985 },
  left: { x: 35, y: 985 },
};

/** How close (grid units) the cursor's target may come to the pet's corner before it moves. */
const CORNER_ZONE = { dx: 230, minY: 700 };

/**
 * Which corner the pet should wait in while the agent works on `target`. It stays where it is
 * (default right) unless the target lands in its own corner, then crosses to the other one, so the
 * pet never covers what is being clicked and does not bounce between corners on every step.
 */
export function sidelineSide(target: GridPoint | null, current: Side): Side {
  if (!target) return current;
  const corner = SIDELINE[current];
  const inCorner = Math.abs(target.x - corner.x) < CORNER_ZONE.dx && target.y > CORNER_ZONE.minY;
  return inCorner ? (current === "right" ? "left" : "right") : current;
}

// ---------------------------------------------------------------------------------------------
// Role replies — the judge, recovery and generator models answer in JSON (roso's role prompts).
// ---------------------------------------------------------------------------------------------

function extractJsonObject(content: string): Record<string, unknown> | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export type JudgeVerdict = { achieved: boolean; missing: string };

/** The judge's `{"achieved": bool, "missing": "..."}`; `null` when it is not a usable verdict. */
export function parseJudgeReply(content: string): JudgeVerdict | null {
  const json = extractJsonObject(content);
  if (!json) return null;
  const raw = json.achieved ?? json.done ?? json.success;
  const achieved =
    typeof raw === "boolean" ? raw : typeof raw === "string" ? /^(true|yes)$/i.test(raw.trim()) : null;
  if (achieved === null) return null;
  const missing = typeof json.missing === "string" ? json.missing.trim().slice(0, 300) : "";
  return { achieved, missing };
}

export type RecoveryAdvice = { diagnosis: string; steps: string[] };

/** The recovery model's `{"diagnosis": "...", "steps": [...]}`; `null` when it says nothing usable. */
export function parseRecoveryReply(content: string): RecoveryAdvice | null {
  const json = extractJsonObject(content);
  if (!json) return null;
  const diagnosis = typeof json.diagnosis === "string" ? json.diagnosis.trim().slice(0, 300) : "";
  const steps = Array.isArray(json.steps)
    ? json.steps.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 4)
    : [];
  return diagnosis || steps.length ? { diagnosis, steps } : null;
}

/** The generator's `{"response": "..."}`, or `null`. */
export function parseGeneratorReply(content: string): string | null {
  const json = extractJsonObject(content);
  const text = json && typeof json.response === "string" ? json.response.trim() : "";
  return text ? text.slice(0, 600) : null;
}

/**
 * Splices a recovery plan in (roso's `splice_recovery`): finished steps stay as the record of
 * progress, every unfinished step is replaced by the recovery model's route, the first one active.
 */
export function replaceOpenSteps(plan: PlanStep[], titles: string[]): PlanStep[] {
  const fresh = createPlan(titles);
  if (fresh.length === 0) return plan;
  const closed = plan.filter((step) => step.status === "done" || step.status === "skipped");
  return [...closed.slice(-4), ...fresh];
}

/** Marks every unfinished step done, once the judge has confirmed the goal on screen. */
export function completeAllSteps(plan: PlanStep[]): PlanStep[] {
  return plan.map((step) =>
    step.status === "pending" || step.status === "active" ? { ...step, status: "done" } : step,
  );
}
