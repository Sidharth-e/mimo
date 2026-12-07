import { useEffect, useState } from "react";
import { claimHitTesting } from "../../lib/hitTesting";
import { fetchCursorPosition } from "../../lib/tauri";
import { GRID_MAX } from "./locomotion";

const HOVER_POLL_MS = 90;
/** Slack around the sprite's box, so a cursor on the glow still counts as on the pet. */
const HOVER_PAD_PX = 6;

/**
 * Whether the real cursor is over the pet, and — while it is — the window's hit-testing claimed so
 * the pet can be clicked (the overlay is click-through otherwise).
 *
 * `enabled` must be false whenever a click on the pet would be wrong: the prompt or a confirmation
 * owning interactivity, or the agent driving the mouse — a hit-testing overlay would swallow the
 * agent's own clicks, and the agent's cursor passing over the pet is not the user saying hello.
 */
export function usePetHover(
  ref: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setHovered(false);
      return;
    }
    let inside = false;
    let cancelled = false;
    const tick = async () => {
      const point = await fetchCursorPosition().catch(() => null);
      const box = ref.current?.getBoundingClientRect();
      if (cancelled) return;
      const next =
        !!point &&
        !!box &&
        box.width > 0 &&
        isInside(
          { x: (point.x / GRID_MAX) * window.innerWidth, y: (point.y / GRID_MAX) * window.innerHeight },
          box,
        );
      if (next === inside) return;
      inside = next;
      setHovered(next);
      claimHitTesting("pet", next);
    };
    const id = window.setInterval(() => void tick(), HOVER_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      claimHitTesting("pet", false);
      setHovered(false);
    };
  }, [enabled, ref]);

  return hovered;
}

export function isInside(
  point: { x: number; y: number },
  box: { left: number; right: number; top: number; bottom: number },
): boolean {
  return (
    point.x >= box.left - HOVER_PAD_PX &&
    point.x <= box.right + HOVER_PAD_PX &&
    point.y >= box.top - HOVER_PAD_PX &&
    point.y <= box.bottom + HOVER_PAD_PX
  );
}
