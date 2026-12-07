import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { GRID_MAX } from "../pet/locomotion";
import { usePrefersReducedMotion } from "../pet/useReducedMotion";
import { glidePath, type Point } from "./glide";
import type { CursorTone } from "./harness";
import { useAssistantStore, type AgentPhase } from "./store";

// The agent's own cursor, ported from roso's PointerOverlay: it glides along the same eased arc
// the real mouse takes (`GlidePath` in control.rs), leaves a comet trail, snaps target-lock
// brackets onto what it is about to act on, ripples on a click, and carries a live status chip.
// The overlay window is content-protected, so none of this appears in the model's screenshots.

/** The real cursor starts its glide a beat after the cue is set; lead it slightly. */
const LEAD_MS = 60;
const LOCK_BOX_PX = 34;

const TONE_VAR: Record<CursorTone, string> = {
  primary: "var(--primary)",
  success: "var(--success)",
  error: "var(--error)",
  warning: "var(--warning)",
};

const PHASE_LABEL: Partial<Record<AgentPhase, string>> = {
  planning: "Planning",
  thinking: "Thinking",
  verifying: "Verifying",
  recovering: "Recovering",
  reporting: "Wrapping up",
};

function toPx(x: number, y: number): Point {
  return {
    x: (Math.min(GRID_MAX, Math.max(0, x)) / GRID_MAX) * window.innerWidth,
    y: (Math.min(GRID_MAX, Math.max(0, y)) / GRID_MAX) * window.innerHeight,
  };
}

export function AiCursor() {
  const aiCursor = useAssistantStore((state) => state.aiCursor);
  const phase = useAssistantStore((state) => state.phase);
  const reducedMotion = usePrefersReducedMotion();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<Point | null>(null);
  const frameRef = useRef<number | null>(null);
  const [trail, setTrail] = useState<{ key: number; d: string; ms: number } | null>(null);
  const [arrived, setArrived] = useState(false);
  const [restPx, setRestPx] = useState<Point | null>(null);

  const target = aiCursor ? toPx(aiCursor.x, aiCursor.y) : null;
  const targetKey = target ? `${Math.round(target.x)}:${Math.round(target.y)}` : null;

  useLayoutEffect(() => {
    if (!target) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      posRef.current = null;
      setTrail(null);
      return;
    }
    const place = (p: Point) => {
      if (rootRef.current) {
        rootRef.current.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      }
    };
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    const from = posRef.current;
    posRef.current = target;
    setRestPx(target);

    const path = from ? glidePath(from, target) : null;
    if (!from || !path || path.durationMs === 0 || reducedMotion) {
      // First appearance drops in at the target rather than flying across the screen.
      place(target);
      setTrail(null);
      setArrived(true);
      return;
    }

    const ms = path.durationMs + LEAD_MS;
    setArrived(false);
    setTrail({ key: Date.now(), d: path.svg, ms });
    const startedAt = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - startedAt) / ms);
      place(path.pointAt(t));
      if (t < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        frameRef.current = null;
        setArrived(true);
      }
    };
    place(from);
    frameRef.current = requestAnimationFrame(tick);
    // `targetKey` stands in for `target`, which is a fresh object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, reducedMotion]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  if (!aiCursor || !restPx) return null;

  const tone = TONE_VAR[aiCursor.tone ?? "primary"];
  const thinking = !aiCursor.clicking && phase !== "acting" && phase !== "idle";
  const chipText = thinking ? (PHASE_LABEL[phase] ?? "Thinking") : (aiCursor.verb ?? "Working");
  const flipX = restPx.x > window.innerWidth - 300;
  const flipY = restPx.y > window.innerHeight - 140;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
      style={{ "--agent-tone": tone } as CSSProperties}
    >
      {trail && !reducedMotion ? (
        <svg key={trail.key} className="agent-trail fixed inset-0 size-full overflow-visible" style={{ animationDelay: `${trail.ms}ms` }}>
          <path
            d={trail.d}
            pathLength={1}
            fill="none"
            stroke="var(--agent-tone)"
            strokeOpacity={0.5}
            strokeWidth={2.5}
            strokeLinecap="round"
            className="agent-trail-path"
            style={{ animationDuration: `${trail.ms}ms` }}
          />
        </svg>
      ) : null}

      {arrived && !thinking ? (
        <TargetLock key={aiCursor.seq ?? 0} at={restPx} acting={aiCursor.clicking} />
      ) : null}

      <div
        ref={(el) => {
          rootRef.current = el;
          // Mounting after the effect ran (first cue): put the arrow where the effect meant to.
          if (el && frameRef.current === null && posRef.current) {
            el.style.transform = `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`;
          }
        }}
        className="absolute left-0 top-0 will-change-transform"
      >
        <AgentArrow thinking={thinking} />
        <div
          className={`absolute flex flex-col gap-1 ${flipX ? "right-2.5 items-end" : "left-[22px] items-start"} ${flipY ? "bottom-1.5 flex-col-reverse" : "top-6"}`}
        >
          <span className="agent-chip">
            <SparkIcon spinning={thinking} />
            <span key={chipText} className="agent-chip-text">
              {chipText}
              {thinking ? <ThinkingDots /> : null}
            </span>
            {aiCursor.step && !thinking ? (
              <span className="num rounded-full bg-white/20 px-1.5 text-[10px] font-semibold">{aiCursor.step}</span>
            ) : null}
            <span className="agent-chip-shimmer" />
          </span>
          {aiCursor.label && !thinking ? (
            <span className="agent-label">{aiCursor.label}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AgentArrow({ thinking }: { thinking: boolean }) {
  return (
    <div className="relative h-[30px] w-[26px]">
      <span className="absolute -left-4 -top-4 size-8 rounded-full bg-(--agent-tone) opacity-40 blur-md" />
      <svg
        width="26"
        height="30"
        viewBox="0 0 26 30"
        className={`relative ${thinking ? "agent-bob" : ""}`}
        style={{ filter: "drop-shadow(0 2px 6px rgb(0 0 0 / 0.35)) drop-shadow(0 0 8px var(--agent-tone))" }}
      >
        <defs>
          <linearGradient id="agent-cursor-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--agent-tone)" />
            <stop offset="1" stopColor="var(--tertiary)" />
          </linearGradient>
        </defs>
        <path
          d="M2 1.5 L2 24.5 L8.2 18.6 L12.4 28 L16.6 26.1 L12.5 16.9 L21 16.9 Z"
          fill="url(#agent-cursor-fill)"
          stroke="white"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function TargetLock({ at, acting }: { at: Point; acting: boolean }) {
  const size = LOCK_BOX_PX;
  const arm = 10;
  return (
    <div
      className="agent-lock fixed left-0 top-0"
      style={{ width: size, height: size, transform: `translate(${at.x - size / 2}px, ${at.y - size / 2}px)` }}
    >
      <div className={`absolute inset-0 rounded-[10px] bg-(--agent-tone)/10 ${acting ? "agent-lock-pulse" : ""}`} style={{ boxShadow: "0 0 0 1px color-mix(in srgb, var(--agent-tone) 25%, transparent), 0 0 24px color-mix(in srgb, var(--agent-tone) 30%, transparent)" }} />
      <span className="absolute left-0 top-0 rounded-tl-[8px] border-l-2 border-t-2 border-(--agent-tone)" style={{ width: arm, height: arm }} />
      <span className="absolute right-0 top-0 rounded-tr-[8px] border-r-2 border-t-2 border-(--agent-tone)" style={{ width: arm, height: arm }} />
      <span className="absolute bottom-0 left-0 rounded-bl-[8px] border-b-2 border-l-2 border-(--agent-tone)" style={{ width: arm, height: arm }} />
      <span className="absolute bottom-0 right-0 rounded-br-[8px] border-b-2 border-r-2 border-(--agent-tone)" style={{ width: arm, height: arm }} />
      <span className="agent-scan absolute inset-x-1 h-[2px] rounded-full" />
      {acting ? (
        <>
          <span className="agent-ripple absolute rounded-full border-2 border-(--agent-tone)" style={{ left: size / 2 - 10, top: size / 2 - 10 }} />
          <span className="agent-ripple absolute rounded-full border-2 border-(--agent-tone)" style={{ left: size / 2 - 10, top: size / 2 - 10, animationDelay: "180ms" }} />
        </>
      ) : null}
    </div>
  );
}

function SparkIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" className={spinning ? "agent-spark-spin" : ""}>
      <path
        d="M12 1.5c.6 4.9 3.6 7.9 10.5 10.5-6.9 2.6-9.9 5.6-10.5 10.5C11.4 17.6 8.4 14.6 1.5 12 8.4 9.4 11.4 6.4 12 1.5Z"
        fill="white"
      />
    </svg>
  );
}

function ThinkingDots() {
  return (
    <span className="ml-0.5 inline-flex gap-[2px]">
      {[0, 1, 2].map((i) => (
        <span key={i} className="agent-dot inline-block size-[3px] rounded-full bg-white" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </span>
  );
}
