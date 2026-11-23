import { create } from "zustand";
import type { GridPoint } from "../../lib/schemas";
import type { PetActivity } from "../pet/state";

export type CursorMode = "docked" | "following" | "pinned";

export const HOME_POINT: GridPoint = { x: 500, y: 950 };

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
};

export type ApprovalDecision = "allow" | "allow-all" | "deny";

export type PendingStep = {
  description: string;
  important: boolean;
};

export type PendingConfirmation = {
  title?: string;
  description: string;
  steps?: PendingStep[];
  resolve: (decision: ApprovalDecision) => void;
};

export type AiCursorState = GridPoint & {
  clicking: boolean;
  label?: string;
};

type AssistantState = {
  open: boolean;
  settingsOpen: boolean;
  bubble: string | null;
  pointer: GridPoint | null;
  aiCursor: AiCursorState | null;
  cursorMode: CursorMode;
  followMouse: boolean;
  cursorVisible: boolean;
  // When the user last *asked* for the pet with an explicit gesture, stamped by every action
  // that shows it (spec §4.1). A hotkey is hardware input, so it resets the OS idle timer the
  // away rule reads: without this stamp the summon key runs the pet in and the away rule runs
  // it straight back out. Deliberately not refreshed by later input — a hold the user's typing
  // could extend would suppress the away rule for the whole of a working session.
  requestedAt: number | null;
  talking: boolean;
  activity: PetActivity;
  history: ChatMessage[];
  pending: PendingConfirmation | null;
  setOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setBubble: (bubble: string | null) => void;
  setPointer: (pointer: GridPoint | null) => void;
  setAiCursor: (aiCursor: AiCursorState | null) => void;
  pointAt: (point: GridPoint) => void;
  dock: () => void;
  goHome: () => void;
  toggleFollowMouse: () => void;
  toggleCursorVisible: () => void;
  setTalking: (talking: boolean) => void;
  setActivity: (activity: PetActivity) => void;
  stopComputerControl: () => void;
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
  aiCursor: null,
  cursorMode: "docked",
  followMouse: false,
  cursorVisible: true,
  requestedAt: null,
  talking: false,
  activity: "idle",
  history: [],
  pending: null,
  setOpen: (open) =>
    set((state) => ({
      open,
      settingsOpen: open ? state.settingsOpen : false,
      cursorMode: open ? "docked" : state.followMouse ? "following" : state.cursorMode,
    })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  toggleOpen: () =>
    set((state) => {
      const nextOpen = !state.open;
      return {
        open: nextOpen,
        settingsOpen: nextOpen ? state.settingsOpen : false,
        cursorVisible: nextOpen ? true : state.cursorVisible,
        requestedAt: nextOpen ? Date.now() : state.requestedAt,
        cursorMode: nextOpen ? "docked" : state.followMouse ? "following" : "docked",
        pointer: nextOpen ? state.pointer : null,
      };
    }),
  setBubble: (bubble) => set({ bubble }),
  setPointer: (pointer) =>
    set((state) => ({
      pointer,
      cursorVisible: pointer ? true : state.cursorVisible,
      requestedAt: pointer ? Date.now() : state.requestedAt,
      cursorMode: pointer ? "pinned" : state.followMouse ? "following" : "docked",
    })),
  setAiCursor: (aiCursor) => set({ aiCursor }),
  pointAt: (point) =>
    set({
      pointer: point,
      cursorMode: "pinned",
      cursorVisible: true,
      requestedAt: Date.now(),
    }),
  dock: () =>
    set({
      pointer: null,
      cursorMode: "docked",
      cursorVisible: true,
      requestedAt: Date.now(),
    }),
  goHome: () =>
    set((state) => ({
      pointer: null,
      cursorMode: state.followMouse ? "following" : "docked",
    })),
  toggleFollowMouse: () =>
    set((state) => {
      const nextFollow = !state.followMouse;
      return {
        followMouse: nextFollow,
        pointer: null,
        cursorVisible: true,
        requestedAt: Date.now(),
        cursorMode: nextFollow ? "following" : "docked",
        bubble: nextFollow ? "Following your mouse" : "Docked at home",
      };
    }),
  toggleCursorVisible: () =>
    set((state) => ({
      cursorVisible: !state.cursorVisible,
      // Stamped on the hiding press too, and that costs nothing: `resolvePresence` returns
      // `hidden` on `!cursorVisible` before the hold row is ever reached (§4).
      requestedAt: Date.now(),
    })),
  setTalking: (talking) => set({ talking }),
  setActivity: (activity) => set({ activity }),
  stopComputerControl: () =>
    set((state) => {
      if (state.pending) {
        state.pending.resolve("deny");
      }
      return {
        pending: null,
        open: false,
        settingsOpen: false,
        pointer: null,
        aiCursor: null,
        talking: false,
        cursorMode: state.followMouse ? "following" : "docked",
        bubble: "Stopped",
      };
    }),
  setHistory: (history) => set({ history: history.slice(-MAX_HISTORY) }),
  setPending: (pending) => set({ pending }),
  reset: () =>
    set((state) => ({
      bubble: null,
      pointer: null,
      aiCursor: null,
      cursorMode: state.followMouse ? "following" : "docked",
      history: [],
    })),
}));
