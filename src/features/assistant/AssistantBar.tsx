import { useEffect, useRef, useState, type FormEvent } from "react";
import { SettingsPanel } from "./SettingsPanel";
import { useAssistantStore } from "./store";
import { useHasApiKey } from "./useApiKey";
import { useAskAssistant } from "./useAssistant";

const MAX_PROMPT_CHARS = 1000;

export function AssistantBar() {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const settingsOpen = useAssistantStore((state) => state.settingsOpen);
  const setSettingsOpen = useAssistantStore((state) => state.setSettingsOpen);
  const { data: hasKey, isSuccess } = useHasApiKey();
  const { mutate, isPending } = useAskAssistant();
  const [prompt, setPrompt] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const focusInput = () => {
      inputRef.current?.focus();
    };
    focusInput();
    const timer = window.setTimeout(focusInput, 60);
    window.addEventListener("focus", focusInput);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", focusInput);
    };
  }, [open]);

  if (!open) return null;
  if (settingsOpen || (isSuccess && !hasKey)) return <SettingsPanel />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || isPending) return;
    setPrompt("");
    setOpen(false);
    mutate(text);
  };

  return (
    <form
      onSubmit={submit}
      className="surface fixed bottom-16 left-1/2 flex w-[560px] max-w-[90vw] -translate-x-1/2 items-center gap-2 p-2"
    >
      <label htmlFor="assistant-prompt" className="sr-only">
        Ask mimo
      </label>
      <input
        id="assistant-prompt"
        ref={inputRef}
        value={prompt}
        maxLength={MAX_PROMPT_CHARS}
        onChange={(event) => setPrompt(event.target.value)}
        placeholder="Ask mimo anything about your screen…"
        autoComplete="off"
        className="field"
      />
      <button
        type="button"
        className="btn-secondary"
        aria-label="Settings"
        onClick={() => setSettingsOpen(true)}
      >
        ⚙
      </button>
      <button type="submit" className="btn-primary" disabled={isPending || !prompt.trim()}>
        Ask
      </button>
    </form>
  );
}
