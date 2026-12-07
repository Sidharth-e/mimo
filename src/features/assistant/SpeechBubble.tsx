import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { claimHitTesting } from "../../lib/hitTesting";
import { fetchCursorPosition } from "../../lib/tauri";
import { GRID_MAX } from "../pet/locomotion";
import { useAssistantStore } from "./store";

const HOVER_POLL_MS = 90;

/**
 * The overlay is click-through, so the toast's close button can only be clicked while the window
 * accepts hits. This polls the real cursor and accepts hits only while it is over the toast — and
 * never while the prompt or a confirmation owns interactivity, or while the agent is driving the
 * mouse (a hit-testing overlay would swallow the agent's own clicks).
 */
function useHoverHitTesting(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  const open = useAssistantStore((s) => s.open);
  const pending = useAssistantStore((s) => s.pending !== null);
  const running = useAssistantStore((s) => s.runStartedAt !== null);
  const enabled = active && !open && !pending && !running;

  useEffect(() => {
    if (!enabled) return;
    let on = false;
    let cancelled = false;
    const tick = async () => {
      const point = await fetchCursorPosition().catch(() => null);
      const box = ref.current?.getBoundingClientRect();
      if (cancelled) return;
      const px = point ? { x: (point.x / GRID_MAX) * window.innerWidth, y: (point.y / GRID_MAX) * window.innerHeight } : null;
      const inside =
        !!px && !!box && px.x >= box.left - 4 && px.x <= box.right + 4 && px.y >= box.top - 4 && px.y <= box.bottom + 4;
      if (inside !== on) {
        on = inside;
        claimHitTesting("bubble", inside);
      }
    };
    const id = window.setInterval(() => void tick(), HOVER_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      if (on) claimHitTesting("bubble", false);
    };
  }, [enabled, ref]);
}

const BUBBLE_TTL_MS = 20_000;

// The bubble's own box: `w-[260px]` with an 8px gutter each side is what the pet anchor's clamp
// below assumes, and the same 8px is the gap it keeps above the pet's head. One width for both
// anchors, so a message does not reflow under the user when the pet leaves and the bubble
// changes place.
const BUBBLE_GAP_PX = 8;

// The talking bob (`.bubble-talking` in globals.css) lifts the bubble by 3px. It used to be
// `animate-bounce`, which lifts by a quarter of the box's own height, and the allowance below is
// still sized for that: it is an upper bound, so the smaller bob only leaves margin. A transform is not part of the layout the fit test
// below measures. A message placed with exactly the room above the pet's head to spare would
// therefore spend the three seconds it is talking with its first quarter above the window's top
// edge: five lines of a 400px box, silently. The lift counts as height as far as that edge is
// concerned, and the allowance is **unconditional** rather than keyed on `talking`: a conditional
// one would move the bubble between its two anchors every time a talk test started or ended, which
// is a worse artefact than a message resting one line lower than it could have.
const BOUNCE_LIFT_RATIO = 0.25;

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
// This is the pet anchor's **position and nothing else**. The half that makes it a *ride* rather
// than merely a place is `RIDE` below, and the split is deliberate rather than tidy.
const PET_ANCHOR: React.CSSProperties = {
  bottom: `calc(100% - var(--y) + var(--pet-h) + ${BUBBLE_GAP_PX}px)`,
  left: "clamp(8px, calc(var(--x) - 130px), calc(100% - 268px))",
};

// Riding the pet, as **one value, because its two halves are only correct together**. The wrapper's
// pair holds the pet's *target* and the rig is drawn moving towards it by transitioning `top`/`left`
// over `--leg-ms`, so a bubble placed from the pair without the same transition would jump to the
// destination on the render a leg begins and sit there until the pet caught up: the class names the
// two properties and carries the rig's own timing function, and the inline duration says how long.
//
// **Either half without the other is the bug this pair exists to prevent.** A duration with no
// property list is not "no transition": `transition-property`'s initial value is `all`, and nothing
// in this stylesheet resets it — the built CSS carries only the declarations Tailwind emits for the
// classes actually used, and the only reset is the reduced-motion `transition: none !important`. So
// a duration left standing while the class comes off transitions *everything that changed*, which on
// a switch of anchors is both coordinates **and** `transform` (`-translate-x-1/2` to none): the
// bubble slides from the window's bottom centre up over the pet, over up to `MAX_LEG_MS`, which is
// exactly the crossing `riding` below exists to prevent. Hence one object, consumed twice, so that
// no later edit can set the duration without the property list.
// Where the tail meets the bubble's bottom edge: under the pet (`--x`) less the bubble's own clamped
// `left`, held 18px inside either rounded corner. `100vw` rather than `100%` because the custom
// property resolves on the tail, whose `%` would be the bubble's width, not the window's.
const TAIL_X = "clamp(18px, calc(var(--x) - clamp(8px, calc(var(--x) - 130px), calc(100vw - 268px))), 242px)";

const RIDE = {
  className: "transition-[bottom,left] ease-out",
  transitionDuration: "var(--leg-ms)",
};

/**
 * The bubble, and the two things about it that moved: where it hangs, and what decides that
 * (spec §9).
 *
 * `headroom` is the room the pet leaves above its head, in CSS pixels, or `null` when the pet is
 * not on screen at all. `Pet.tsx` derives it from the wrapper's own coordinate rather than reading
 * the rig, which is mid-transition whenever it is interesting. The two positions are:
 *
 * - above the pet's head, riding the wrapper's coordinate as the pet walks;
 * - the window's bottom centre, today's non-pinned position, which §9 keeps as the anchor for a
 *   message that has to outlive the pet's absence.
 *
 * **Which one is a comparison and not a property of the pet's presence** — §9's rule with the
 * arithmetic done, and the reason this file measures itself. `--y` is the pet's *feet* and the
 * wrapper floors it at `clamp(PET_HEIGHT px, …)`, so the pet's head reaches the window's top edge
 * and the room above it reaches zero. A bubble anchored above that head puts its own bottom edge
 * at `-BUBBLE_GAP_PX`: **the whole message off screen, at every message length**, because an empty
 * band is empty whatever is placed in it. The room above the head is therefore what has to be
 * tested, and only the bubble can test it — its text wraps inside a fixed 260px, so its height is
 * a fact about the message and about nothing else. The test is `height · (1 + BOUNCE_LIFT_RATIO)`:
 * the talking bounce lifts the box by a quarter of its own height, and a transform is invisible to
 * layout, so a message placed flush with the room above the head would spend the three seconds it is
 * talking with its first quarter above the window's top edge. When it fits it is §9's first anchor;
 * when it does not, §9's second, whose box is inside the window for any message under `100% - 112px`
 * tall — `(100% - 112px) / 1.25` while bouncing, i.e. 576px on this window, since that anchor is
 * not reached through the fit test and so gets no allowance of its own.
 *
 * **What this does not claim, since the requirement it answers is absolute.** `bottom-28` is a
 * fixed 112px, so the window anchor's box spans from there up to `112px + height` — and a pet
 * standing high, with a message tall enough to reach back up to it, is a state where the bubble is
 * inside the window and clear of its edges but not clear of the *pet*. No placement of the bubble
 * escapes that state: its height is the message's, the two bands it could sit in are what the pet
 * leaves above and below, and the only third place a box this wide could go is *beside* the pet,
 * which is a horizontal rule §9 does not define and this task did not add. What the window anchor
 * buys there is that nothing is lost — the message is whole and on screen, §9's stated priority —
 * where the pet anchor would push the message's first lines out of the top edge instead. The band's
 * arithmetic is written up in the task report.
 *
 * **The measurement is the bubble's own, and it is a measurement of itself.** A layout effect on
 * the very element it is about to place, so the answer lands before the browser paints: no message
 * is ever drawn at one anchor and then seen to jump to the other. `getBoundingClientRect` here
 * reads *this* element and never the animated rig (§5's rule is about the rig); the height is the
 * same at either anchor because the width is fixed; and it is re-read per message, since a second
 * message replaces the first without a null in between. Nothing else can change it — no web font,
 * and `resizable: false`.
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
export function SpeechBubble({ headroom }: { headroom: number | null }) {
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

  // The message's own height, measured on the element it is about to be drawn on. `null` until the
  // first measurement, which is one render the browser never paints — and the window anchor
  // covers it, so the unmeasured state is a sound position rather than a guess.
  const [height, setHeight] = useState<number | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    setHeight(bubbleRef.current?.getBoundingClientRect().height ?? null);
  }, [bubble]);

  // Whether the message hangs above the pet's head: `headroom` against the measured box, which is
  // its height, the gap above the head, and the quarter the bounce lifts it by. `bubble !== null`
  // comes first so that these hooks settle on the window anchor while there is nothing on screen —
  // the next message then appears where it belongs rather than sliding in from wherever the last one
  // was. All of it is above the early return below, where hooks have to be.
  const above =
    bubble !== null &&
    headroom !== null &&
    height !== null &&
    height * (1 + BOUNCE_LIFT_RATIO) + BUBBLE_GAP_PX <= headroom;

  // A move *within* the pet anchor is a ride and wears the transition; a switch of anchors is a
  // cut. The switch that needed this is the one *into* the pet anchor: without it, it is a diagonal
  // slide from the window's bottom centre up to the head — over however many seconds the leg lasts
  // (§5.3), and over the pet on the way. Two reachable routes there: a pet coming back to a message
  // that fits, and a long answer replaced by a shorter one that crosses the threshold. The other
  // direction was already a cut, because the window branch carries no duration at all. Note that the
  // bit gates the *pair* (`RIDE` above) rather than just the class: dropping the class while leaving
  // the inline duration standing is what makes the switch slide, the property list falling back to
  // `all`.
  //
  // Recorded in an effect rather than during the render, unlike `Pet.tsx`'s `previousSide`: React
  // replays renders under `StrictMode` (which `main.tsx` sets), so a render-phase write would be
  // read back by the replay and turn the first cut into a slide — in the development build only,
  // which is the wrong half to get wrong. The ref therefore holds the last *committed* answer.
  useHoverHitTesting(bubbleRef, bubble !== null);

  const wasAbove = useRef(false);
  const riding = above && wasAbove.current;
  useEffect(() => {
    wasAbove.current = above;
  }, [above]);

  if (!bubble) return null;

  const talkClass = talking ? "bubble-talking" : "";
  // `absolute`, not `fixed`: the bubble is a child of the pet's wrapper, which is `fixed inset-0`,
  // so the two boxes are the same and the smaller claim is the true one. The two branches are the
  // bare window position (today's non-pinned one, which needs no transition — it does not move) and
  // the pet anchor, which moves as the pet does. `ride` is the pair above or nothing at all, and
  // both halves are read from it — the class here, the duration in the style below — so a switch of
  // anchors takes the duration away with the property list and is a genuine cut.
  const ride = riding ? RIDE : null;
  const placement = above ? ride?.className ?? "" : "bottom-28 left-1/2 -translate-x-1/2";
  const style = above
    ? ({ ...PET_ANCHOR, transitionDuration: ride?.transitionDuration, "--tail-x": TAIL_X } as React.CSSProperties)
    : undefined;

  return (
    <div
      ref={bubbleRef}
      key={bubble}
      role="status"
      aria-live="polite"
      className={`surface bubble group pointer-events-auto absolute w-[260px] rounded-[18px] py-2.5 pr-9 pl-3.5 ${placement} ${talkClass}`}
      style={style}
    >
      <p className="m-0 text-[13px] leading-[1.45] text-pretty text-foreground">{bubble}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          setBubble(null);
          claimHitTesting("bubble", false);
        }}
        className="absolute top-2 right-2 inline-flex size-5 items-center justify-center rounded-full text-muted opacity-60 transition hover:bg-secondary hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {/* How long the message has left before it clears itself. */}
      <span aria-hidden="true" className="absolute right-4 bottom-0 left-4 h-px overflow-hidden">
        <span
          className="bubble-ttl block h-full bg-[color-mix(in_srgb,var(--primary)_55%,transparent)]"
          style={{ animationDuration: `${BUBBLE_TTL_MS}ms` }}
        />
      </span>
      {above ? <span aria-hidden="true" className="bubble-tail" /> : null}
    </div>
  );
}
