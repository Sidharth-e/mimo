import { useEffect } from "react";
import { useAssistantStore } from "./store";

const BUBBLE_TTL_MS = 20_000;

export function SpeechBubble() {
  const bubble = useAssistantStore((state) => state.bubble);
  const pointer = useAssistantStore((state) => state.pointer);
  const cursorMode = useAssistantStore((state) => state.cursorMode);
  const talking = useAssistantStore((state) => state.talking);
  const setBubble = useAssistantStore((state) => state.setBubble);

  useEffect(() => {
    if (!bubble) return;
    const timer = setTimeout(() => {
      setBubble(null);
    }, BUBBLE_TTL_MS);
    return () => clearTimeout(timer);
  }, [bubble, setBubble]);

  if (!bubble) return null;

  const isPinned = cursorMode === "pinned" && pointer !== null;
  const placement = isPinned
    ? "left-(--x) top-(--y) translate-x-6 translate-y-6"
    : "bottom-28 left-1/2 -translate-x-1/2";
  const bounceClass = talking ? "animate-bounce" : "";

  return (
    <p
      role="status"
      aria-live="polite"
      className={`surface fixed max-w-80 px-4 py-2.5 text-sm leading-snug ${placement} ${bounceClass}`}
      style={
        isPinned
          ? ({ "--x": `${pointer.x / 10}%`, "--y": `${pointer.y / 10}%` } as React.CSSProperties)
          : undefined
      }
    >
      {bubble}
    </p>
  );
}
