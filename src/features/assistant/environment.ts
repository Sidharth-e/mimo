// What the agent knows about the screen beyond pixels: the frontmost app, its window and its
// controls (from the Accessibility tree, see `ax.rs`). Pure functions, unit-tested in
// `environment.test.ts`; the agent loop and tools own the side effects.

import type { GridPoint, GridRect, UiElement, UiSnapshot } from "../../lib/schemas";
import type { WindowAction } from "../../lib/tauri";

/** Below this share of the screen a window is small enough that working in it means misclicks. */
export const SMALL_WINDOW_COVERAGE = 0.6;
const MAX_LISTED_VISIBLE = 70;
const MAX_LISTED_HIDDEN = 20;

export function rectCenter(rect: GridRect): GridPoint {
  return {
    x: Math.round(Math.min(1000, Math.max(0, (rect.x0 + rect.x1) / 2))),
    y: Math.round(Math.min(1000, Math.max(0, (rect.y0 + rect.y1) / 2))),
  };
}

/** Unclamped centre, for geometry on elements that may be scrolled far off-screen. */
function rawCenter(rect: GridRect): GridPoint {
  return { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
}

export function elementId(index: number): string {
  return `e${index}`;
}

/**
 * Normalizes an element id the model wrote: `"[e12]"`, `"E12"` or `12` → `"e12"`, `"f3"` → `"f3"`
 * (`e` ids come from the turn's control list, `f` ids from `find_on_screen`); `null` otherwise.
 */
export function parseElementId(raw: unknown): string | null {
  const text = String(raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (/^\d+$/.test(text)) return `e${text}`;
  return /^[ef]\d+$/.test(text) ? text : null;
}

const INTERACTIVE = new Set([
  "Button",
  "Link",
  "TextField",
  "TextArea",
  "SearchField",
  "CheckBox",
  "RadioButton",
  "PopUpButton",
  "ComboBox",
  "MenuButton",
  "MenuItem",
  "Slider",
  "Incrementor",
  "DisclosureTriangle",
  "Tab",
  "Cell",
]);

export function isInteractive(el: UiElement): boolean {
  return INTERACTIVE.has(el.role);
}

function describeElement(el: UiElement, index: number): string {
  const c = rectCenter(el.rect);
  const label = el.label ? ` "${el.label}"` : "";
  const flags = [el.focused ? "focused" : "", el.enabled ? "" : "disabled"].filter(Boolean).join(",");
  const where = el.visible ? `@(${c.x},${c.y})` : `scroll ${el.scrollHint ?? "?"}`;
  return `[${elementId(index)}] ${el.role}${label} ${where}${flags ? ` ${flags}` : ""}`;
}

/** One line about the window, e.g. `Safari — "Docs" — small (38% of screen) at x 300-700, y 200-600`. */
export function describeWindow(snap: UiSnapshot): string {
  if (!snap.app) return "Frontmost app: unknown";
  const w = snap.window;
  if (!w) {
    return snap.minimizedWindows > 0
      ? `Frontmost app: ${snap.app} — no open window (${snap.minimizedWindows} minimized to the Dock)`
      : `Frontmost app: ${snap.app} — no open window`;
  }
  const state = w.minimized
    ? "minimized"
    : w.fullscreen
      ? "fullscreen"
      : w.coverage < SMALL_WINDOW_COVERAGE
        ? `small (${Math.round(w.coverage * 100)}% of screen)`
        : `${Math.round(w.coverage * 100)}% of screen`;
  const r = w.rect;
  const title = w.title ? ` — "${w.title}"` : "";
  return `Frontmost app: ${snap.app}${title} — ${state} at x ${Math.round(r.x0)}-${Math.round(r.x1)}, y ${Math.round(r.y0)}-${Math.round(r.y1)}`;
}

/**
 * The live environment block appended to the actor's system message every round: the window
 * line, the controls it can click by id, and what is reachable by scrolling. Interactive controls
 * come first; short visible text fills the rest so the model can find content by name.
 */
export function formatEnvironment(snap: UiSnapshot | null): string {
  if (!snap) return "";
  if (!snap.trusted) {
    return "Environment: Accessibility permission is missing, so no control list is available; work from the screenshot.";
  }
  const lines = [`Environment (live, refreshed every turn):`, describeWindow(snap)];
  const indexed = snap.elements.map((el, index) => ({ el, index }));
  const visible = indexed.filter(({ el }) => el.visible);
  const visibleInteractive = visible.filter(({ el }) => isInteractive(el));
  const visibleText = visible.filter(({ el }) => !isInteractive(el) && el.label.length > 0 && el.label.length <= 60);
  const listed = [...visibleInteractive, ...visibleText].slice(0, MAX_LISTED_VISIBLE);
  if (listed.length > 0) {
    listed.sort((a, b) => a.index - b.index);
    lines.push("Visible controls (click_element with the id; @ is the center on the 0-1000 grid):");
    lines.push(...listed.map(({ el, index }) => describeElement(el, index)));
    const omitted = visible.length - listed.length;
    if (omitted > 0) lines.push(`(${omitted} more visible items not listed; use find_on_screen to search them)`);
  } else if (snap.window && !snap.window.minimized) {
    lines.push("No accessible controls were reported for this window (canvas, game or custom UI): work from the screenshot.");
  }
  const hidden = indexed.filter(({ el }) => !el.visible && isInteractive(el) && el.label).slice(0, MAX_LISTED_HIDDEN);
  if (hidden.length > 0) {
    lines.push("Off-screen in a scroll area (click_element scrolls them into view automatically):");
    lines.push(...hidden.map(({ el, index }) => describeElement(el, index)));
  }
  if (snap.scrollAreas.length > 0) {
    const areas = snap.scrollAreas
      .slice(0, 4)
      .map((r) => `x ${Math.round(r.x0)}-${Math.round(r.x1)}, y ${Math.round(r.y0)}-${Math.round(r.y1)}`);
    lines.push(`Scrollable areas: ${areas.join("; ")}`);
  }
  if (snap.truncated) lines.push("(The control list was cut short; the screenshot is the full picture.)");
  return lines.join("\n");
}

/**
 * Whether the frontmost app is plausibly the one the goal is about before the agent has done
 * anything: the goal names it, or points at what is in front ("this window", "here"). Until then
 * the harness leaves the user's windows alone.
 */
export function goalTargetsFrontmost(goal: string, app: string): boolean {
  const text = goal.toLowerCase();
  const name = app.trim().toLowerCase();
  if (name.length >= 2 && text.includes(name)) return true;
  return /\b(this|current|here|open|frontmost)\s+(window|app|page|tab|screen|document|file)\b|\bhere\b|\bon (my|the) screen\b/.test(text);
}

export type Reflex = { action: WindowAction; why: string; key: string };

/**
 * Deterministic fixes the harness applies before the actor's turn, so the model never has to be
 * told to do them: bring back a minimized window, and maximize a small one so targets are big
 * enough to hit. Each fix runs at most once per window per run (`done` holds the keys).
 */
export function planReflex(snap: UiSnapshot | null, done: ReadonlySet<string>): Reflex | null {
  if (!snap?.trusted || !snap.app) return null;
  const w = snap.window;
  const windowKey = `${snap.pid}:${w?.title ?? ""}`;
  if ((!w && snap.minimizedWindows > 0) || w?.minimized) {
    const key = `restore:${snap.pid}`;
    if (!done.has(key)) {
      return { action: "restore", key, why: `${snap.app}'s window was minimized, so mimo restored it` };
    }
    return null;
  }
  if (w && !w.fullscreen && w.coverage < SMALL_WINDOW_COVERAGE) {
    const key = `maximize:${windowKey}`;
    if (!done.has(key)) {
      return {
        action: "maximize",
        key,
        why: `${snap.app}'s window covered only ${Math.round(w.coverage * 100)}% of the screen, so mimo maximized it to make targets easier to hit`,
      };
    }
  }
  return null;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function distance(a: GridRect, b: GridRect): number {
  const ca = rawCenter(a);
  const cb = rawCenter(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y);
}

/**
 * Finds `target` (an element from an older snapshot) in a fresh one: same role and label, closest
 * to where it was. Ids are only stable within a snapshot, so every action re-resolves its target.
 */
export function matchElement(snap: UiSnapshot, target: UiElement): { el: UiElement; index: number } | null {
  const label = normalize(target.label);
  let best: { el: UiElement; index: number } | null = null;
  let bestDistance = Infinity;
  for (let index = 0; index < snap.elements.length; index += 1) {
    const el = snap.elements[index];
    if (el.role !== target.role || normalize(el.label) !== label) continue;
    const d = distance(el.rect, target.rect);
    if (d < bestDistance) {
      best = { el, index };
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Elements whose label contains `query`, best first: exact match, then visible, then interactive,
 * then top-to-bottom.
 */
export function findElements(snap: UiSnapshot, query: string): { el: UiElement; index: number }[] {
  const q = normalize(query);
  if (!q) return [];
  return snap.elements
    .map((el, index) => ({ el, index }))
    .filter(({ el }) => normalize(el.label).includes(q))
    .sort((a, b) => {
      const exact = Number(normalize(b.el.label) === q) - Number(normalize(a.el.label) === q);
      if (exact) return exact;
      const vis = Number(b.el.visible) - Number(a.el.visible);
      if (vis) return vis;
      const inter = Number(isInteractive(b.el)) - Number(isInteractive(a.el));
      if (inter) return inter;
      return a.el.rect.y0 - b.el.rect.y0;
    });
}

/** Where to scroll to move content of scroll area `area` (or the window) — its centre. */
export function scrollPoint(snap: UiSnapshot, area: number | null): GridPoint | null {
  const rect = area !== null ? snap.scrollAreas[area] : (snap.scrollAreas[0] ?? snap.window?.rect);
  return rect ? rectCenter(rect) : null;
}

/** Scroll notches to try for a hidden element: proportional to how far out of view it is. */
export function scrollAmountToward(el: UiElement, viewport: GridRect | undefined): number {
  if (!viewport) return 5;
  const c = rawCenter(el.rect);
  const overshoot =
    el.scrollHint === "down"
      ? c.y - viewport.y1
      : el.scrollHint === "up"
        ? viewport.y0 - c.y
        : el.scrollHint === "right"
          ? c.x - viewport.x1
          : viewport.x0 - c.x;
  const span = el.scrollHint === "left" || el.scrollHint === "right" ? viewport.x1 - viewport.x0 : viewport.y1 - viewport.y0;
  // Aim to land the element mid-viewport; ~1 notch per 4% of the screen, bounded.
  const travel = Math.max(0, overshoot) + span / 2;
  return Math.max(2, Math.min(15, Math.round(travel / 40)));
}
