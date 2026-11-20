import { useEffect } from "react";
import { useAssistantStore } from "./store";

export function ConfirmAction() {
  const pending = useAssistantStore((state) => state.pending);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        pending.resolve("deny");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pending]);

  if (!pending) return null;

  const steps = pending.steps ?? [];
  const isMultiStep = steps.length > 1;
  const title =
    pending.title ??
    (isMultiStep
      ? `mimo wants to run ${steps.length} steps`
      : "mimo wants to control your computer");

  return (
    <div
      role="alertdialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      className="surface fixed top-6 left-1/2 flex w-[460px] max-w-[92vw] -translate-x-1/2 flex-col gap-3 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="confirm-title" className="text-sm font-semibold text-foreground">
          {title}
        </h2>
        {isMultiStep ? (
          <span className="label-caption rounded-md bg-secondary px-2 py-0.5 text-secondary-foreground">
            {steps.length} steps
          </span>
        ) : null}
      </div>

      <div id="confirm-body">
        {isMultiStep ? (
          <ol className="flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2.5">
            {steps.map((step, index) => (
              <li
                key={`${index}-${step.description}`}
                className="flex items-start justify-between gap-2 text-xs leading-snug"
              >
                <span className="num text-foreground">
                  <span className="mr-1.5 text-muted">{index + 1}.</span>
                  {step.description}
                </span>
                {step.important ? (
                  <span className="shrink-0 text-[10px] font-semibold text-warning">
                    Important
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="num text-sm text-muted">{pending.description}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => pending.resolve("deny")}
        >
          Deny
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => pending.resolve("allow-all")}
        >
          Allow all this run
        </button>
        <button
          type="button"
          className="btn-primary"
          autoFocus
          onClick={() => pending.resolve("allow")}
        >
          {isMultiStep ? `Allow ${steps.length} steps` : "Allow"}
        </button>
      </div>
    </div>
  );
}
