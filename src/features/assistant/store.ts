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

export type PendingConfirmation = {
  description: string;
  resolve: (approved: boolean) => void;
};

type AssistantState = {
  open: boolean;
  settingsOpen: boolean;
  bubble: string | null;
  pointer: GridPoint | null;
  cursorMode: CursorMode;
  followMouse: boolean;
  cursorVisible: boolean;
  talking: boolean;
  activity: PetActivity;
  history: ChatMessage[];
  pending: PendingConfirmation | null;
  setOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setBubble: (bubble: string | null) => void;
  setPointer: (pointer: GridPoint | null) => void;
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
  cursorMode: "docked",
  followMouse: false,
  cursorVisible: true,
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
        cursorMode: nextOpen ? "docked" : state.followMouse ? "following" : "docked",
        pointer: nextOpen ? state.pointer : null,
      };
    }),
  setBubble: (bubble) => set({ bubble }),
  setPointer: (pointer) =>
    set((state) => ({
      pointer,
      cursorVisible: pointer ? true : state.cursorVisible,
      cursorMode: pointer ? "pinned" : state.followMouse ? "following" : "docked",
    })),
  pointAt: (point) =>
    set({
      pointer: point,
      cursorMode: "pinned",
      cursorVisible: true,
    }),
  dock: () =>
    set({
      pointer: null,
      cursorMode: "docked",
      cursorVisible: true,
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
        cursorMode: nextFollow ? "following" : "docked",
        bubble: nextFollow ? "Following your mouse" : "Docked at home",
      };
    }),
  toggleCursorVisible: () =>
    set((state) => ({
      cursorVisible: !state.cursorVisible,
    })),
  setTalking: (talking) => set({ talking }),
  setActivity: (activity) => set({ activity }),
  stopComputerControl: () =>
    set((state) => {
      if (state.pending) {
        state.pending.resolve(false);
      }
      return {
        pending: null,
        open: false,
        settingsOpen: false,
        pointer: null,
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
      cursorMode: state.followMouse ? "following" : "docked",
      history: [],
    })),
}));
