import { useEffect, useRef, useState, type FormEvent } from "react";
import { SettingsPanel } from "./SettingsPanel";
import { useAssistantStore } from "./store";
import { useHasApiKey } from "./useApiKey";
import { isStopPrompt, stopEverything, useAskAssistant } from "./useAssistant";

const MAX_PROMPT_CHARS = 1000;

export function AssistantBar() {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const settingsOpen = useAssistantStore((state) => state.settingsOpen);
  const setSettingsOpen = useAssistantStore((state) => state.setSettingsOpen);
  const { data: hasKey, isSuccess } = useHasApiKey();
  const running = useAssistantStore((state) => state.runStartedAt !== null);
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
    if (!text) return;
    // "stop" is a command, not a task: sent as a prompt it would start a fresh run (and clear the
    // native stop flag), so the agent would carry on acting.
    if (isStopPrompt(text)) {
      setPrompt("");
      stopEverything();
      return;
    }
    if (isPending) return;
    setPrompt("");
    setOpen(false);
    mutate(text);
  };

  const canSend = prompt.trim().length > 0 && (!isPending || isStopPrompt(prompt));

  return (
    <form
      onSubmit={submit}
      className="surface assistant-bar fixed bottom-16 left-1/2 flex w-[560px] max-w-[90vw] -translate-x-1/2 items-center gap-1.5 rounded-full py-1.5 pr-1.5 pl-4"
    >
      <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-primary" aria-hidden="true">
        <path
          d="M10 2.5l1.6 4.4a2 2 0 0 0 1.2 1.2l4.4 1.6-4.4 1.6a2 2 0 0 0-1.2 1.2L10 17l-1.6-4.5a2 2 0 0 0-1.2-1.2L2.8 9.7l4.4-1.6a2 2 0 0 0 1.2-1.2z"
          fill="currentColor"
        />
      </svg>
      <label htmlFor="assistant-prompt" className="sr-only">
        Ask mimo
      </label>
      <input
        id="assistant-prompt"
        ref={inputRef}
        value={prompt}
        maxLength={MAX_PROMPT_CHARS}
        onChange={(event) => setPrompt(event.target.value)}
        placeholder="Ask mimo to do something on your screen"
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent px-1.5 py-2 text-[15px] text-foreground outline-none placeholder:text-muted"
        style={{ userSelect: "text", WebkitUserSelect: "text" }}
      />
      <button
        type="button"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        aria-label="Settings"
        title="Settings"
        onClick={() => setSettingsOpen(true)}
      >
        <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="10" cy="10" r="2.6" />
          <path d="M10 2.2v2M10 15.8v2M2.2 10h2M15.8 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M4.5 15.5l1.4-1.4M14.1 5.9l1.4-1.4" strokeLinecap="round" />
        </svg>
      </button>
      {running ? (
        <button
          type="button"
          aria-label="Stop the current task"
          title="Stop (⌃⌥S)"
          onClick={() => {
            setPrompt("");
            stopEverything();
          }}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-error px-3.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error"
        >
          <span className="size-2.5 rounded-[2px] bg-current" aria-hidden="true" />
          Stop
        </button>
      ) : null}
      <button
        type="submit"
        aria-label="Send"
        title="Send (Return)"
        disabled={!canSend}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[opacity,transform] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:scale-95 disabled:bg-secondary disabled:text-muted"
      >
        {isPending ? (
          <svg viewBox="0 0 16 16" className="agent-spin size-4" aria-hidden="true">
            <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <path d="M8 13V3.5M3.8 7.5L8 3.3l4.2 4.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </form>
  );
}
