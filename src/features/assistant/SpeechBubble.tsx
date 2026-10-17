import { useEffect } from "react";
import { useAssistantStore } from "./store";

const BUBBLE_TTL_MS = 20_000;

// The bubble's own box: `w-[260px]` with an 8px gutter each side is what the pet anchor's clamp
// below assumes, and the same 8px is the gap it keeps above the pet's head. One width for both
// anchors, so a message does not reflow under the user when the pet leaves and the bubble
// changes place.
const BUBBLE_GAP_PX = 8;

// The pet anchor, as CSS. The vertical half first, because that is the non-obvious one: `--y` is
// the pet's **feet** — the rig anchors its *bottom* on the coordinate (`-translate-y-full`) — so
// the distance from the window's bottom up to the head is `100% - var(--y)` plus the pet's own
// height (`--pet-h`, published by the wrapper, since this file has no manifest of its own), and
// the bubble's bottom edge sits a gap above that, growing upward from there. Horizontally it is
// the *window* that is clamped against, not the pet: the bubble is 260px wide, so it may hang
// from `--x - 130px` to `--x + 130px` and is held an 8px gutter inside either edge — which is
// also what keeps it on screen while the pet itself is out past the edge during a run. `--x` is
// a length already (`clamp(72px, x%, …)`, and the bare `x%` during the two run phases), so this
// composes with it rather than re-deriving it. Both `100%`s resolve against the wrapper, which is
// the viewport, which is what every `%` inside the pair resolves against too.
//
// `transitionDuration` is the second half of riding the pet rather than merely being near it: the
// wrapper's pair holds the pet's *target*, and the rig is drawn moving towards it by transitioning
// `top`/`left` over `--leg-ms`, so a bubble placed from the pair without the same transition would
// jump to the destination on the render a leg begins and sit there until the pet caught up. The
// class that names the two properties — `transition-[bottom,left] ease-out` — is on the element
// itself and carries the rig's own timing function, so the two move in lockstep.
const PET_ANCHOR: React.CSSProperties = {
  bottom: `calc(100% - var(--y) + var(--pet-h) + ${BUBBLE_GAP_PX}px)`,
  left: "clamp(8px, calc(var(--x) - 130px), calc(100% - 268px))",
  transitionDuration: "var(--leg-ms)",
};

/**
 * The bubble, and the one thing about it that moved: where it hangs (spec §9).
 *
 * `anchor` names the **pet's presence**, not the pointer's — it is the pet's own visibility bit,
 * `Pet.tsx`'s phase, and the two positions are:
 *
 * - `"pet"`: above the pet's head, riding the wrapper's coordinate as the pet walks.
 * - `"window"`: the window's bottom centre, today's non-pinned position, which §9 keeps as the
 *   anchor for a message that has to outlive the pet's absence.
 *
 * **There is deliberately no third, pointer-anchored case, and that is a decision rather than an
 * omission.** The bubble used to place itself at the pointer whenever `cursorMode === "pinned"`,
 * offset 6px right and *down* from the pet's feet-anchored coordinate — i.e. on the pet — which
 * is the user's complaint. It does not need an anchor of its own: whenever the pet is pinned it
 * *is* at the pointer (`resolveLegTarget` sends a pinned pet to `locomotionTarget`), so the pet
 * anchor already puts the bubble over the pointer, one pet-height higher. The only render where
 * the pointer anchor said something the pet anchor does not is a pet latched away with a message
 * still live — `⌃⌥H` clears neither `pointer` nor `cursorMode`, so `pointer` stays non-null and
 * the old bubble went on hovering at it. That case is §9's: the latch is absolute and a message
 * must never be lost to the pet's absence, and the position §9 gives for a pet that is not on
 * screen is the window anchor.
 */
export function SpeechBubble({ anchor }: { anchor: "pet" | "window" }) {
  const bubble = useAssistantStore((state) => state.bubble);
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

  const bounceClass = talking ? "animate-bounce" : "";
  // `absolute`, not `fixed`: the bubble is a child of the pet's wrapper, which is `fixed inset-0`,
  // so the two boxes are the same and the smaller claim is the true one. The two branches are the
  // bare window position (today's non-pinned one, which needs no transition — it does not move)
  // and the pet anchor, which moves as the pet does and therefore names the two properties it
  // transitions and the rig's own easing.
  const placement =
    anchor === "window"
      ? "bottom-28 left-1/2 -translate-x-1/2"
      : "transition-[bottom,left] ease-out";

  return (
    <p
      role="status"
      aria-live="polite"
      className={`surface absolute w-[260px] px-4 py-2.5 text-sm leading-snug ${placement} ${bounceClass}`}
      style={anchor === "pet" ? PET_ANCHOR : undefined}
    >
      {bubble}
    </p>
  );
}
