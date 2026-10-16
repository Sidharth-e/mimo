import { create } from "zustand";
import type { GridPoint } from "../../lib/schemas";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
};

export type PendingConfirmation = {
  description: string;
  resolve: (approved: boolean) => void;
};

type AssistantState = {
  open: boolean;
  settingsOpen: boolean;
  bubble: string | null;
  pointer: GridPoint | null;
  history: ChatMessage[];
  pending: PendingConfirmation | null;
  setOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setBubble: (bubble: string | null) => void;
  setPointer: (pointer: GridPoint | null) => void;
  setHistory: (history: ChatMessage[]) => void;
  setPending: (pending: PendingConfirmation | null) => void;
  reset: () => void;
};

const MAX_HISTORY = 24;

export const useAssistantStore = create<AssistantState>((set) => ({
  open: false,
  settingsOpen: false,
  bubble: null,
  pointer: null,
  history: [],
  pending: null,
  setOpen: (open) => set((state) => ({ open, settingsOpen: open ? state.settingsOpen : false })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  toggleOpen: () => set((state) => ({ open: !state.open })),
  setBubble: (bubble) => set({ bubble }),
  setPointer: (pointer) => set({ pointer }),
  setHistory: (history) => set({ history: history.slice(-MAX_HISTORY) }),
  setPending: (pending) => set({ pending }),
  reset: () => set({ bubble: null, pointer: null, history: [] }),
}));
