import { useEffect } from "react";
import { useAssistantStore } from "./store";

const BUBBLE_TTL_MS = 20_000;

export function SpeechBubble() {
  const bubble = useAssistantStore((state) => state.bubble);
  const pointer = useAssistantStore((state) => state.pointer);
  const setBubble = useAssistantStore((state) => state.setBubble);
  const setPointer = useAssistantStore((state) => state.setPointer);

  useEffect(() => {
    if (!bubble) return;
    const timer = setTimeout(() => {
      setBubble(null);
      setPointer(null);
    }, BUBBLE_TTL_MS);
    return () => clearTimeout(timer);
  }, [bubble, setBubble, setPointer]);

  if (!bubble) return null;

  const placement = pointer
    ? "left-(--x) top-(--y) translate-x-6 translate-y-6"
    : "bottom-32 left-1/2 -translate-x-1/2";

  return (
    <p
      role="status"
      aria-live="polite"
      className={`surface fixed max-w-80 px-4 py-2.5 text-sm leading-snug ${placement}`}
      style={
        pointer
          ? ({ "--x": `${pointer.x / 10}%`, "--y": `${pointer.y / 10}%` } as React.CSSProperties)
          : undefined
      }
    >
      {bubble}
    </p>
  );
}
