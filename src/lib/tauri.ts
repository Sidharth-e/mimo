import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import {
  screenCaptureSchema,
  systemStatsSchema,
  type ScreenCapture,
  type SystemStats,
} from "./schemas";

export type OverlayAction =
  | { type: "click"; x: number; y: number; button?: "left" | "right"; double?: boolean }
  | { type: "type_text"; text: string }
  | { type: "press"; keys: string }
  | { type: "scroll"; amount: number }
  | { type: "open_url"; url: string }
  | { type: "open_app"; name: string };

export const ASSISTANT_LABEL = "assistant";

export async function fetchSystemStats(): Promise<SystemStats> {
  return systemStatsSchema.parse(await invoke("system_stats"));
}

export async function captureScreen(): Promise<ScreenCapture> {
  return screenCaptureSchema.parse(await invoke("capture_screen"));
}

export function performAction(action: OverlayAction): Promise<void> {
  return invoke("perform_action", { action });
}

export function setInteractive(interactive: boolean): Promise<void> {
  return invoke("set_interactive", { label: ASSISTANT_LABEL, interactive });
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
