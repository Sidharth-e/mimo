import { HOME_POINT, useAssistantStore } from "./store";
import { useCursorPosition } from "./useAssistant";

export function PointerCursor() {
  const pointer = useAssistantStore((state) => state.pointer);
  const cursorMode = useAssistantStore((state) => state.cursorMode);
  const cursorVisible = useAssistantStore((state) => state.cursorVisible);
  const talking = useAssistantStore((state) => state.talking);
  const { data: liveCursor } = useCursorPosition(cursorVisible && cursorMode === "following");

  if (!cursorVisible) return null;

  const target =
    cursorMode === "pinned" && pointer
      ? pointer
      : cursorMode === "following"
        ? (liveCursor ?? HOME_POINT)
        : HOME_POINT;

  const speedClass = cursorMode === "following" ? "duration-100" : "duration-500";
  const bounceClass = talking ? "animate-bounce" : "";
  const poseClass = cursorMode === "docked" ? "-translate-x-1/2 rotate-45" : "-translate-x-1 -translate-y-1";

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`pointer-events-none fixed top-(--y) left-(--x) size-10 fill-tertiary stroke-background drop-shadow-lg transition-[top,left,transform] ease-out ${speedClass} ${poseClass} ${bounceClass}`}
      style={
        { "--x": `${target.x / 10}%`, "--y": `${target.y / 10}%` } as React.CSSProperties
      }
    >
      <path d="M4 2l16 9-7 2-3 7z" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
