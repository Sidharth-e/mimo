import { create } from "zustand";
import type { GridPoint } from "../../lib/schemas";
import type { PetActivity } from "../pet/state";
import { SIDELINE, sidelineSide, type CursorTone, type PlanStep, type Side } from "./harness";

export type CursorMode = "docked" | "following" | "pinned";

/** Where the pet docks: the bottom-right corner (the rig's clamp keeps it fully on screen). */
export const HOME_POINT: GridPoint = { x: 930, y: 950 };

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

/** A question the agent asked mid-run (`ask_user`); `resolve(null)` means the user skipped it. */
export type PendingQuestion = {
  question: string;
  options: string[];
  resolve: (answer: string | null) => void;
};

export type AiCursorState = GridPoint & {
  /** True while the action lands (click, drag, type): drives the target-lock pulse and ripple. */
  clicking: boolean;
  label?: string;
  /** Status-chip verb, e.g. "Clicking" (roso's `verbFor`). */
  verb?: string;
  /** Agent step number shown on the chip. */
  step?: number;
  tone?: CursorTone;
  /** Bumped per cue so a repeated click on the same spot still replays the lock animation. */
  seq?: number;
};

/** Where the agent is in roso's classify → plan → act → verify → report loop. */
export type AgentPhase =
  | "idle"
  | "planning"
  | "acting"
  | "thinking"
  | "verifying"
  | "recovering"
  | "reporting";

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
  phase: AgentPhase;
  plan: PlanStep[];
  /** Steps executed in the current run, for the progress panel. */
  stepCount: number;
  runStartedAt: number | null;
  history: ChatMessage[];
  pending: PendingConfirmation | null;
  question: PendingQuestion | null;
  setOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setBubble: (bubble: string | null) => void;
  setPointer: (pointer: GridPoint | null) => void;
  setAiCursor: (aiCursor: AiCursorState | null) => void;
  pointAt: (point: GridPoint) => void;
  /** Park the pet in a bottom corner, clear of `target`, while the AI cursor works. */
  escort: (target: GridPoint | null) => void;
  setPhase: (phase: AgentPhase) => void;
  setPlan: (plan: PlanStep[]) => void;
  beginRun: () => void;
  bumpStep: () => void;
  /** End of a run: clear the cursor and send the pet home; the plan stays for a moment. */
  endRun: () => void;
  dock: () => void;
  goHome: () => void;
  toggleFollowMouse: () => void;
  toggleCursorVisible: () => void;
  setTalking: (talking: boolean) => void;
  setActivity: (activity: PetActivity) => void;
  stopComputerControl: () => void;
  setHistory: (history: ChatMessage[]) => void;
  setPending: (pending: PendingConfirmation | null) => void;
  setQuestion: (question: PendingQuestion | null) => void;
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
  phase: "idle",
  plan: [],
  stepCount: 0,
  runStartedAt: null,
  history: [],
  pending: null,
  question: null,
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
  escort: (target) =>
    set((state) => {
      const current: Side = state.pointer && state.pointer.x < 500 ? "left" : "right";
      const side = sidelineSide(target, current);
      const point = SIDELINE[side];
      // Unchanged corner: keep the same object so the pet's leg is not restarted.
      if (state.cursorMode === "pinned" && state.pointer?.x === point.x && state.pointer.y === point.y) {
        return {};
      }
      return { pointer: point, cursorMode: "pinned", cursorVisible: true, requestedAt: Date.now() };
    }),
  setPhase: (phase) => set({ phase }),
  setPlan: (plan) => set({ plan }),
  beginRun: () =>
    set({
      phase: "thinking",
      activity: "thinking",
      plan: [],
      stepCount: 0,
      runStartedAt: Date.now(),
      // Step aside straight away: the AI cursor does the work, the pet watches from its corner.
      pointer: SIDELINE.right,
      cursorMode: "pinned",
      cursorVisible: true,
      requestedAt: Date.now(),
    }),
  bumpStep: () => set((state) => ({ stepCount: state.stepCount + 1 })),
  endRun: () =>
    set((state) => ({
      phase: "idle",
      aiCursor: null,
      runStartedAt: null,
      pointer: null,
      cursorMode: state.followMouse ? "following" : "docked",
    })),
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
      state.question?.resolve(null);
      return {
        pending: null,
        question: null,
        open: false,
        settingsOpen: false,
        pointer: null,
        aiCursor: null,
        phase: "idle",
        plan: [],
        runStartedAt: null,
        talking: false,
        cursorMode: state.followMouse ? "following" : "docked",
        bubble: "Stopped",
      };
    }),
  setHistory: (history) => set({ history: history.slice(-MAX_HISTORY) }),
  setPending: (pending) => set({ pending }),
  setQuestion: (question) => set({ question }),
  reset: () =>
    set((state) => ({
      bubble: null,
      pointer: null,
      aiCursor: null,
      phase: "idle",
      plan: [],
      cursorMode: state.followMouse ? "following" : "docked",
      history: [],
    })),
}));
