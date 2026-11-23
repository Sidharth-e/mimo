import type { CSSProperties } from "react";
import { GRID_MAX } from "../pet/locomotion";
import { useAssistantStore } from "./store";

export function AiCursor() {
  const aiCursor = useAssistantStore((state) => state.aiCursor);
  if (!aiCursor) return null;

  const leftPct = `${(Math.min(GRID_MAX, Math.max(0, aiCursor.x)) / GRID_MAX) * 100}%`;
  const topPct = `${(Math.min(GRID_MAX, Math.max(0, aiCursor.y)) / GRID_MAX) * 100}%`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      <div
        className="absolute left-(--ai-x) top-(--ai-y) transition-[left,top] duration-150 ease-out"
        style={{ "--ai-x": leftPct, "--ai-y": topPct } as CSSProperties}
      >
        <div className="relative -translate-x-1 -translate-y-1">
          {aiCursor.clicking ? (
            <span className="absolute -left-3 -top-3 size-8 animate-ping rounded-full bg-primary/40" />
          ) : null}
          <span className="absolute -left-2 -top-2 size-6 rounded-full border-2 border-primary/70 bg-primary/15" />
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            className="relative drop-shadow-md text-primary"
          >
            <path
              d="M4 3L11.5 20.5L14.2 13.8L20.8 11.2L4 3Z"
              fill="currentColor"
              stroke="var(--primary-foreground)"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
          <span className="ml-4 -mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-foreground shadow-sm num">
            <span className="size-1.5 rounded-full bg-primary" />
            AI {Math.round(aiCursor.x)},{Math.round(aiCursor.y)}
            {aiCursor.label ? ` · ${aiCursor.label}` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
