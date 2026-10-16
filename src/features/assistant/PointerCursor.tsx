import { useAssistantStore } from "./store";

export function PointerCursor() {
  const pointer = useAssistantStore((state) => state.pointer);
  if (!pointer) return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="pointer-events-none fixed top-(--y) left-(--x) size-9 -translate-x-1 -translate-y-1 fill-tertiary stroke-background drop-shadow-lg transition-[top,left] duration-500 ease-out"
      style={
        { "--x": `${pointer.x / 10}%`, "--y": `${pointer.y / 10}%` } as React.CSSProperties
      }
    >
      <path d="M4 2l16 9-7 2-3 7z" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
