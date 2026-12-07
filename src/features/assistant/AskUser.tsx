import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAssistantStore } from "./store";

/**
 * The agent's mid-run question (`ask_user`): its options as buttons, plus a free answer. The run
 * waits on it; Skip (or Escape) answers nothing and the agent carries on with its best guess.
 */
export function AskUser() {
  const question = useAssistantStore((state) => state.question);
  const [answer, setAnswer] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!question) return;
    setAnswer("");
    const focus = () => inputRef.current?.focus();
    const timer = window.setTimeout(focus, 60);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") question.resolve(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [question]);

  if (!question) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = answer.trim();
    if (text) question.resolve(text);
  };

  return (
    <form
      role="dialog"
      aria-labelledby="ask-user-question"
      onSubmit={submit}
      className="surface assistant-bar fixed top-6 left-1/2 flex w-[460px] max-w-[92vw] -translate-x-1/2 flex-col gap-3 p-4"
    >
      <p id="ask-user-question" className="m-0 text-sm leading-snug font-medium text-foreground">
        {question.question}
      </p>
      {question.options.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {question.options.map((option) => (
            <button key={option} type="button" className="btn-secondary" onClick={() => question.resolve(option)}>
              {option}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <label htmlFor="ask-user-answer" className="sr-only">
          Your answer
        </label>
        <input
          id="ask-user-answer"
          ref={inputRef}
          value={answer}
          maxLength={500}
          onChange={(event) => setAnswer(event.target.value)}
          placeholder={question.options.length > 0 ? "Or type a different answer" : "Type your answer"}
          autoComplete="off"
          className="field"
        />
        <button type="button" className="btn-secondary" onClick={() => question.resolve(null)}>
          Skip
        </button>
        <button type="submit" className="btn-primary" disabled={!answer.trim()}>
          Answer
        </button>
      </div>
    </form>
  );
}
