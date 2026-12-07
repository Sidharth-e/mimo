import { useEffect, useState } from "react";
import { formatElapsed } from "./agent";
import { ROLE_MODELS, type AgentRole } from "./roles";
import { useAssistantStore, type AgentPhase } from "./store";

// roso's HUD panel, condensed: the live phase, step count, elapsed time and the plan checklist,
// in the window's top-right corner while a run is active and for a few seconds after it ends.
// Display-only (the overlay is click-through), so it never steals input from the user's apps.

const LINGER_MS = 5000;
// The tail of the linger spent fading out, so the panel leaves instead of vanishing.
const EXIT_MS = 280;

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
  const [leaving, setLeaving] = useState(false);
  const [lastStart, setLastStart] = useState<number | null>(null);

  const running = runStartedAt !== null;

  useEffect(() => {
    if (running) {
      setLastStart(runStartedAt);
      setLingering(false);
      setLeaving(false);
      const id = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(id);
    }
    if (lastStart === null) return;
    setNow(Date.now());
    setLingering(true);
    const fade = window.setTimeout(() => setLeaving(true), LINGER_MS - EXIT_MS);
    const id = window.setTimeout(() => setLingering(false), LINGER_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(id);
    };
    // `lastStart` is written by this effect; re-running on it would restart the linger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, runStartedAt]);

  if (!running && !lingering) return null;

  const copy = PHASE_COPY[phase];
  const finished = !running;
  const elapsed = formatElapsed(now - (runStartedAt ?? lastStart ?? now));
  const done = plan.filter((s) => s.status === "done" || s.status === "skipped").length;
  const actions = `${stepCount} ${stepCount === 1 ? "action" : "actions"}`;

  return (
    <section
      aria-live="polite"
      className={`surface agent-panel pointer-events-none fixed top-4 right-4 z-40 w-[288px] overflow-hidden ${leaving ? "agent-panel-out" : ""}`}
      style={{ "--panel-tone": copy.tone } as React.CSSProperties}
    >
      <header className="flex items-center gap-2.5 px-3.5 pt-3 pb-2.5">
        <PhaseGlyph running={running} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-foreground">{copy.label}</span>
            <span className="ml-auto text-[11px] font-medium text-muted tabular-nums">{elapsed}</span>
          </div>
          <p className="m-0 mt-0.5 truncate text-[11px] text-muted">
            {copy.role ? (
              <span title={`${copy.role} agent`}>
                <span className="text-(--panel-tone)">{copy.role}</span> on {shortModel(ROLE_MODELS[copy.role])},{" "}
              </span>
            ) : null}
            <span className="tabular-nums">
              {plan.length > 0 ? `${done} of ${plan.length} steps, ` : ""}
              {actions}
            </span>
          </p>
        </div>
      </header>

      {plan.length > 0 ? (
        <>
          <div className="flex gap-1 px-3.5" aria-hidden="true">
            {plan.map((step, i) => (
              <span
                key={i}
                className={`agent-seg h-[3px] flex-1 rounded-full ${
                  step.status === "done"
                    ? "bg-(--panel-tone)"
                    : step.status === "skipped"
                      ? "bg-(--panel-tone) opacity-40"
                      : step.status === "active"
                        ? "agent-seg-active"
                        : "bg-secondary"
                }`}
              />
            ))}
          </div>
          <ol className="m-0 flex max-h-[220px] list-none flex-col gap-px overflow-hidden px-2 pt-2 pb-2">
            {plan.map((step, i) => {
              const active = step.status === "active";
              return (
                <li
                  key={i}
                  className={`flex items-start gap-2.5 rounded-lg px-1.5 py-1 text-[12px] leading-[1.35] ${
                    active ? "bg-[color-mix(in_srgb,var(--panel-tone)_12%,transparent)]" : ""
                  }`}
                >
                  <StepMark status={step.status} />
                  <span
                    className={
                      active
                        ? "font-medium text-foreground"
                        : step.status === "pending"
                          ? "text-muted"
                          : finished
                            ? "text-foreground/80"
                            : "text-muted"
                    }
                  >
                    {step.title}
                    {step.status === "skipped" ? <span className="text-muted"> (skipped)</span> : null}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <div className="pb-1" />
      )}
    </section>
  );
}

function PhaseGlyph({ running }: { running: boolean }) {
  if (!running) {
    return (
      <span className="agent-done-pop flex size-7 shrink-0 items-center justify-center rounded-full bg-(--panel-tone) text-background">
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
          <path d="M4 8.4l2.6 2.6L12 5.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  return (
    <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--panel-tone)_16%,transparent)]">
      <svg viewBox="0 0 28 28" className="agent-spin absolute inset-0 size-7" aria-hidden="true">
        <circle cx="14" cy="14" r="12.5" fill="none" stroke="var(--panel-tone)" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="20 60" />
      </svg>
      <span className="size-2 rounded-full bg-(--panel-tone)" />
    </span>
  );
}

function StepMark({ status }: { status: string }) {
  if (status === "done") {
    return (
      <svg viewBox="0 0 16 16" className="mt-px size-4 shrink-0 text-(--panel-tone)" aria-label="Done">
        <circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.18" />
        <path d="M5 8.3l2 2 4-4.3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "active") {
    return (
      <span className="mt-px flex size-4 shrink-0 items-center justify-center" aria-label="In progress">
        <svg viewBox="0 0 16 16" className="agent-spin size-4" aria-hidden="true">
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--panel-tone)" strokeOpacity="0.25" strokeWidth="1.75" />
          <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="var(--panel-tone)" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  if (status === "skipped") {
    return (
      <span className="mt-px flex size-4 shrink-0 items-center justify-center" aria-label="Skipped">
        <span className="h-[1.5px] w-2 rounded-full bg-muted" />
      </span>
    );
  }
  return (
    <span className="mt-px flex size-4 shrink-0 items-center justify-center" aria-label="Pending">
      <span className="size-3 rounded-full border-[1.5px] border-muted/45" />
    </span>
  );
}
