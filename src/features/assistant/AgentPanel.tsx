import { useEffect, useState } from "react";
import { formatElapsed } from "./agent";
import { ROLE_MODELS, type AgentRole } from "./roles";
import { useAssistantStore, type AgentPhase } from "./store";

// roso's HUD panel, condensed: the live phase, step count, elapsed time and the plan checklist,
// in the window's top-right corner while a run is active and for a few seconds after it ends.
// Display-only (the overlay is click-through), so it never steals input from the user's apps.

const LINGER_MS = 5000;

// Which agent (and so which model) owns each phase — shown so the user can see the hand-offs.
const PHASE_COPY: Record<AgentPhase, { label: string; tone: string; role: AgentRole | null }> = {
  idle: { label: "Done", tone: "var(--success)", role: null },
  planning: { label: "Planning", tone: "var(--tertiary)", role: "planner" },
  thinking: { label: "Thinking", tone: "var(--primary)", role: "actor" },
  acting: { label: "Acting", tone: "var(--primary)", role: "actor" },
  verifying: { label: "Verifying", tone: "var(--info)", role: "judge" },
  recovering: { label: "Recovering", tone: "var(--warning)", role: "recovery" },
  reporting: { label: "Wrapping up", tone: "var(--tertiary)", role: "generator" },
};

function shortModel(model: string): string {
  return model.replace(/:cloud$|-cloud$/, "");
}

export function AgentPanel() {
  const phase = useAssistantStore((s) => s.phase);
  const plan = useAssistantStore((s) => s.plan);
  const stepCount = useAssistantStore((s) => s.stepCount);
  const runStartedAt = useAssistantStore((s) => s.runStartedAt);
  const [now, setNow] = useState(() => Date.now());
  const [lingering, setLingering] = useState(false);
  const [lastStart, setLastStart] = useState<number | null>(null);

  const running = runStartedAt !== null;

  useEffect(() => {
    if (running) {
      setLastStart(runStartedAt);
      setLingering(false);
      const id = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(id);
    }
    if (lastStart === null) return;
    setLingering(true);
    const id = window.setTimeout(() => setLingering(false), LINGER_MS);
    return () => window.clearTimeout(id);
    // `lastStart` is written by this effect; re-running on it would restart the linger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, runStartedAt]);

  if (!running && !lingering) return null;

  const copy = PHASE_COPY[phase];
  const elapsed = formatElapsed(now - (runStartedAt ?? lastStart ?? now));
  const done = plan.filter((s) => s.status === "done" || s.status === "skipped").length;

  return (
    <section
      aria-live="polite"
      className="surface agent-panel pointer-events-none fixed top-4 right-4 z-40 w-[260px] overflow-hidden p-3"
      style={{ "--panel-tone": copy.tone } as React.CSSProperties}
    >
      <header className="flex items-center gap-2">
        <span className="relative flex size-2.5">
          {running ? (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-(--panel-tone) opacity-60" />
          ) : null}
          <span className="relative inline-flex size-2.5 rounded-full bg-(--panel-tone)" />
        </span>
        <span className="text-xs font-semibold text-foreground">{copy.label}</span>
        {copy.role ? (
          <span
            title={`${copy.role} agent`}
            className="num truncate rounded-md bg-secondary px-1.5 py-px text-[9px] text-muted"
          >
            {copy.role} · {shortModel(ROLE_MODELS[copy.role])}
          </span>
        ) : null}
        <span className="num ml-auto text-[10px] text-muted">
          {stepCount} steps · {elapsed}
        </span>
      </header>

      {plan.length > 0 ? (
        <>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-(--panel-tone) transition-[width] duration-500"
              style={{ width: `${(done / plan.length) * 100}%` }}
            />
          </div>
          <ol className="mt-2 flex flex-col gap-1">
            {plan.map((step, i) => (
              <li key={i} className="flex items-start gap-2 text-[11px] leading-snug">
                <StepMark status={step.status} />
                <span
                  className={
                    step.status === "active"
                      ? "font-medium text-foreground"
                      : step.status === "pending"
                        ? "text-muted"
                        : "text-muted line-through decoration-muted/50"
                  }
                >
                  {step.title}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

function StepMark({ status }: { status: string }) {
  if (status === "done") {
    return (
      <svg viewBox="0 0 16 16" className="mt-px size-3.5 shrink-0 text-success">
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="M4.8 8.2l2.1 2.1 4.3-4.6" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "active") {
    return (
      <span className="mt-px flex size-3.5 shrink-0 items-center justify-center rounded-full border-2 border-(--panel-tone)">
        <span className="size-1.5 rounded-full bg-(--panel-tone)" />
      </span>
    );
  }
  if (status === "skipped") {
    return <span className="mt-[5px] h-px w-3.5 shrink-0 bg-muted" />;
  }
  return <span className="mt-px size-3.5 shrink-0 rounded-full border border-border" />;
}
