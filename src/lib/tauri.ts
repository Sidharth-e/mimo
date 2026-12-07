import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import {
  gridPointSchema,
  screenCaptureSchema,
  settledCaptureSchema,
  type SettledCapture,
  systemStatsSchema,
  type GridPoint,
  type ScreenCapture,
  type SystemStats,
  uiSnapshotSchema,
  type UiSnapshot,
} from "./schemas";

export type OverlayAction =
  | { type: "move_mouse"; x: number; y: number }
  | {
      type: "click";
      x: number;
      y: number;
      button?: "left" | "right" | "middle";
      double?: boolean;
      clicks?: number;
    }
  | { type: "drag"; from_x: number; from_y: number; to_x: number; to_y: number }
  | { type: "type_text"; text: string; press_return?: boolean }
  | { type: "press"; keys: string }
  | {
      type: "scroll";
      amount: number;
      direction?: "up" | "down" | "left" | "right";
      x?: number;
      y?: number;
    }
  | { type: "open_url"; url: string }
  | { type: "open_app"; name: string }
  | { type: "paste_text"; text: string; press_return?: boolean };

export const ASSISTANT_LABEL = "assistant";

export async function fetchSystemStats(): Promise<SystemStats> {
  return systemStatsSchema.parse(await invoke("system_stats"));
}

export async function captureScreen(): Promise<ScreenCapture> {
  return screenCaptureSchema.parse(await invoke("capture_screen"));
}

export async function captureRegion(
  x: number,
  y: number,
  span?: number,
): Promise<ScreenCapture> {
  return screenCaptureSchema.parse(await invoke("capture_region", { x, y, span }));
}

export async function fetchCursorPosition(): Promise<GridPoint | null> {
  return gridPointSchema.nullable().parse(await invoke("cursor_position"));
}

export async function fetchInputIdleSeconds(): Promise<number | null> {
  return z.number().nullable().parse(await invoke("input_idle_seconds"));
}

export function performAction(action: OverlayAction): Promise<void> {
  return invoke("perform_action", { action });
}

/** Resolves once the screen has stopped changing (or `maxMs` passes); true if it settled. */
export async function waitScreenStable(maxMs: number): Promise<boolean> {
  return z.boolean().parse(await invoke("wait_screen_stable", { maxMs }));
}

/**
 * Waits for the screen to settle (or `maxMs` to pass), then screenshots the frame the wait
 * ended on: one fewer screen grab than `waitScreenStable` followed by `captureScreen`.
 */
export async function settleAndCaptureScreen(maxMs: number): Promise<SettledCapture> {
  return settledCaptureSchema.parse(await invoke("settle_and_capture", { maxMs }));
}

/** Remembers the current screen for `screenChange`. */
export function screenBaseline(): Promise<void> {
  return invoke("screen_baseline");
}

/** Fraction (0-1) of the screen that changed since `screenBaseline`. */
export async function screenChange(): Promise<number> {
  return z.number().parse(await invoke("screen_change"));
}

/** The frontmost app, its window and its controls, from the Accessibility tree. */
export async function uiSnapshot(): Promise<UiSnapshot> {
  return uiSnapshotSchema.parse(await invoke("ui_snapshot"));
}

export type WindowAction = "maximize" | "restore" | "focus";

export async function windowControl(action: WindowAction): Promise<string> {
  return z.string().parse(await invoke("window_control", { action }));
}

export async function readClipboard(): Promise<string> {
  return z.string().parse(await invoke("read_clipboard"));
}

const windowTextSchema = z.object({
  app: z.string(),
  title: z.string(),
  text: z.string(),
  truncated: z.boolean(),
});
export type WindowText = z.infer<typeof windowTextSchema>;

export async function readWindowText(): Promise<WindowText> {
  return windowTextSchema.parse(await invoke("read_window_text"));
}

/** Writes a new file into ~/Downloads (never overwriting) and returns its full path. */
export async function saveTextFile(name: string, content: string): Promise<string> {
  return z.string().parse(await invoke("save_text_file", { name, content }));
}

const browserInfoSchema = z.object({
  browser: z.string(),
  active: z.number(),
  tabs: z.array(z.object({ index: z.number(), title: z.string(), url: z.string() })),
});
export type BrowserInfo = z.infer<typeof browserInfoSchema>;

/** The frontmost browser's tabs; with `switchTo` (1-based), activates that tab first. */
export async function browserTabs(switchTo?: number): Promise<BrowserInfo> {
  return browserInfoSchema.parse(await invoke("browser_tabs", { switchTo: switchTo ?? null }));
}

export function resumeActions(): Promise<void> {
  return invoke("resume_actions");
}

export function stopActions(): Promise<void> {
  return invoke("stop_actions");
}

export function setInteractive(interactive: boolean): Promise<void> {
  return invoke("set_interactive", { label: ASSISTANT_LABEL, interactive });
}

/** Toggle click-through only (no focus change), for hover-to-click affordances. */
export function setHitTesting(enabled: boolean): Promise<void> {
  return invoke("set_hit_testing", { label: ASSISTANT_LABEL, enabled });
}

export async function fetchOllamaApiKey(): Promise<string | null> {
  return z.string().nullable().parse(await invoke("ollama_api_key"));
}

export function saveOllamaApiKey(key: string): Promise<void> {
  return invoke("save_ollama_api_key", { key });
}

export function clearOllamaApiKey(): Promise<void> {
  return invoke("clear_ollama_api_key");
}
