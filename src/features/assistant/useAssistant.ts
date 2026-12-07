import { useMutation, useQuery } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { gridPointSchema } from "../../lib/schemas";
import { fetchCursorPosition, setInteractive, stopActions } from "../../lib/tauri";
import { askAssistant, stopActiveAgentRun } from "./agent";
import { useAssistantStore } from "./store";

const TOGGLE_EVENT = "assistant://toggle";
const POINT_HERE_EVENT = "assistant://point-here";
const FOLLOW_MOUSE_EVENT = "assistant://follow-mouse";
const GO_HOME_EVENT = "assistant://go-home";
const TALK_TEST_EVENT = "assistant://talk-test";
const TOGGLE_CURSOR_EVENT = "assistant://toggle-cursor";
const STOP_EVENT = "assistant://stop";

const TALK_TEST_DURATION_MS = 3000;
const CURSOR_POLL_INTERVAL_MS = 40;

export function useCursorPosition(enabled: boolean) {
  return useQuery({
    queryKey: ["cursor-position"],
    queryFn: fetchCursorPosition,
    enabled,
    refetchInterval: enabled ? CURSOR_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
}

/** A prompt that means "stop what you are doing", not a new task to carry out. */
const STOP_PROMPT = /^\s*(stop+|cancel|abort|halt|quit|enough|never ?mind|nvm)\b[\s.!]*(it|that|now|please|pls)?[\s.!]*$/i;

export function isStopPrompt(text: string): boolean {
  return STOP_PROMPT.test(text);
}

/**
 * Ends the active run everywhere: aborts the JS agent loop, blocks native input in Rust (the same
 * flag ⌃⌥S sets), and resets the overlay. `native: false` skips the Rust half when the shortcut
 * has already done it.
 */
export function stopEverything({ native = true }: { native?: boolean } = {}) {
  stopActiveAgentRun();
  if (native) void stopActions().catch(() => undefined);
  useAssistantStore.getState().stopComputerControl();
}

export function useAskAssistant() {
  const setBubble = useAssistantStore((state) => state.setBubble);
  const setTalking = useAssistantStore((state) => state.setTalking);

  return useMutation({
    mutationFn: askAssistant,
    onMutate: () => setBubble("Thinking…"),
    onSuccess: (text) => {
      setBubble(text);
      setTalking(true);
      setTimeout(() => {
        useAssistantStore.getState().setTalking(false);
      }, TALK_TEST_DURATION_MS);
    },
    onError: (error) => setBubble(error.message),
  });
}

export function useAssistantController() {
  const open = useAssistantStore((state) => state.open);
  const hasPending = useAssistantStore((state) => state.pending !== null || state.question !== null);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const talkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const startTalkTest = () => {
      const store = useAssistantStore.getState();
      if (talkTimerRef.current) {
        clearTimeout(talkTimerRef.current);
      }
      store.setTalking(true);
      if (!store.bubble) {
        store.setBubble("Testing, one two three! Ready to help on your screen.");
      }
      talkTimerRef.current = setTimeout(() => {
        useAssistantStore.getState().setTalking(false);
      }, TALK_TEST_DURATION_MS);
    };

    const unlisteners = [
      listen(TOGGLE_EVENT, () => useAssistantStore.getState().toggleOpen()),
      listen(POINT_HERE_EVENT, async (event) => {
        const parsed = gridPointSchema.nullable().safeParse(event.payload);
        const point =
          (parsed.success ? parsed.data : null) ?? (await fetchCursorPosition());
        if (point) {
          useAssistantStore.getState().pointAt(point);
        }
      }),
      listen(FOLLOW_MOUSE_EVENT, () => useAssistantStore.getState().toggleFollowMouse()),
      listen(GO_HOME_EVENT, () => useAssistantStore.getState().dock()),
      listen(TALK_TEST_EVENT, startTalkTest),
      listen(TOGGLE_CURSOR_EVENT, () => useAssistantStore.getState().toggleCursorVisible()),
      // The shortcut has already set the Rust-side stop flag; this ends the JS run.
      listen(STOP_EVENT, () => stopEverything({ native: false })),
    ];

    return () => {
      if (talkTimerRef.current) {
        clearTimeout(talkTimerRef.current);
      }
      for (const unlisten of unlisteners) {
        void unlisten.then((dispose) => dispose());
      }
    };
  }, []);

  useEffect(() => {
    void setInteractive(open || hasPending);
  }, [open, hasPending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);
}
