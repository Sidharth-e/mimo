import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import {
  gridPointSchema,
  screenCaptureSchema,
  systemStatsSchema,
  type GridPoint,
  type ScreenCapture,
  type SystemStats,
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

export async function readClipboard(): Promise<string> {
  return z.string().parse(await invoke("read_clipboard"));
}

export function resumeActions(): Promise<void> {
  return invoke("resume_actions");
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
