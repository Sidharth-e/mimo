import { useMutation } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { setInteractive } from "../../lib/tauri";
import { askAssistant } from "./agent";
import { useAssistantStore } from "./store";

const TOGGLE_EVENT = "assistant://toggle";

export function useAskAssistant() {
  const setBubble = useAssistantStore((state) => state.setBubble);

  return useMutation({
    mutationFn: askAssistant,
    onMutate: () => setBubble("Thinking…"),
    onSuccess: (text) => setBubble(text),
    onError: (error) => setBubble(error.message),
  });
}

export function useAssistantController() {
  const open = useAssistantStore((state) => state.open);
  const hasPending = useAssistantStore((state) => state.pending !== null);
  const toggleOpen = useAssistantStore((state) => state.toggleOpen);
  const setOpen = useAssistantStore((state) => state.setOpen);

  useEffect(() => {
    const unlisten = listen(TOGGLE_EVENT, toggleOpen);
    return () => {
      void unlisten.then((dispose) => dispose());
    };
  }, [toggleOpen]);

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
