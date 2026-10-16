import { useEffect, useRef, useState } from "react";

/** The pet's four visibility states (spec §6.2). */
export type VisibilityPhase = "in" | "leaving" | "out" | "arriving";

/**
 * The margin each phase timer carries over the leg it is timing.
 *
 * The timer cannot start before the transition it times: this hook's effect runs after the commit
 * that wrote the new target, so it is already a frame behind, and `legMs` is a duration measured
 * from a distance the browser has only just been asked to cover. The margin also has to absorb the
 * asymmetry the plan records — the entrance distance is *not* the exit's, because a summoned pet
 * walks in from the edge to wherever presence says now, which can be most of the window, while
 * both timers are fed the exit's `legMs`.
 *
 * Deliberately no larger. The caller's anchor is frozen for the whole of a run, since it is the
 * exit geometry for a run that has not begun yet, so a long slack keeps the exit side stale for
 * longer after the pet has arrived. Firing early is the cheaper of the two failures: the target an
 * entrance moves to is always in range, and an in-range target clamps to itself, so a timer that
 * fires early restores `--x`'s clamp without the pet moving a pixel (spec §5.4).
 */
const PHASE_SLACK_MS = 250;

/**
 * Whether the pet is drawn at all, and — for the two frames of an entrance — where it comes in from
 * (spec §6.2-§6.4).
 *
 * ```
 * in ──wantVisible false──▶ leaving ──leg done──▶ out  (renders nothing)
 *  ▲                             │                  │
 *  └────── leg done ── arriving ◀──wantVisible true──┘
 * ```
 *
 * The machine takes and returns **no side**: where the pet leaves by, and therefore where it comes
 * back in from, is the caller's pre-exit anchor, which is the one place it can be frozen without
 * lagging the prop that froze it. A hook-side copy would be the stale one.
 *
 * **The two prop-driven transitions are resolved during the render and the resolved value is what
 * this hook returns** — React's "adjusting state when a prop changes" pattern, the one `useLegs`
 * already uses for the leg, with the state write below added only so the timers' own transitions
 * have something to move. Not returning the resolved phase, and letting the caller see the state
 * one render later, is a real failure and not a matter of taste. `wantVisible` is built from
 * `presence`, and the moment it goes false the pet *is* `hidden` or `aside` — so
 * `resolveLegTarget` answers `HOME_POINT` for it, and a caller that rendered once more with the old
 * phase would hand that home target to two things at once: its anchor, which would read `x: 500`
 * and pin *every* exit to the right edge (`exitSide(500)` is `"right"`), and `useLegs`, whose
 * `armedFor` would then be home — so the run off the edge would be *timed* from home instead of
 * from where the pet stands, and the leaving timer, which the caller measures from the anchor,
 * would fire with the pet still mostly on screen. That is §6.1's symptom — a pet that vanishes
 * mid-run — arrived at from the ordering rather than from a missing leg.
 *
 * **`legMs` is read when a transition arms its timer, never a dependency.** The value measured at
 * the moment the exit began is the correct one, and a later render passing a different `legMs`
 * must not re-arm the leaving timer shorter and cull the pet mid-run.
 */
export function usePetVisibility(opts: {
  wantVisible: boolean;
  legMs: number;
  reducedMotion: boolean;
}): { phase: VisibilityPhase } {
  const { wantVisible, legMs, reducedMotion } = opts;

  // The mount state is the *answer*, not `in`: a pet nothing has asked for is not run off the
  // nearest edge before it has ever been drawn.
  const [phase, setPhase] = useState<VisibilityPhase>(() => (wantVisible ? "in" : "out"));

  // Read by the timer effect below, which is keyed on the phase alone — see the doc comment: a
  // transition's length is fixed when the transition begins.
  const legMsRef = useRef(legMs);
  legMsRef.current = legMs;

  let next = phase;
  if (reducedMotion) {
    // §7.4: the preference skips both runs — `in` ↔ `out` in one step, nothing in between. A flip
    // *during* a run lands on the same pair, so the preference is honoured the render it changes
    // rather than at a timer that no longer has a walk to time.
    next = wantVisible ? "in" : "out";
  } else if (!wantVisible && (phase === "in" || phase === "arriving")) {
    // §6.2's exit, and the abort of an entrance the user interrupted: either way the pet is off the
    // screen by the end of the run, so the legs are the same and `leaving` is the state.
    next = "leaving";
  } else if (wantVisible && (phase === "leaving" || phase === "out")) {
    // §6.3's failsafe, and why it is stated as "from any phase": `⌃⌥H`, `⌃⌥D`, `⌃⌥F` and `⌃⌥P` all
    // set `cursorVisible`, so any of them recovers a pet whose timer never fired. One guard covers
    // both arrivals: from `out` the pet mounts outside and walks in, and from `leaving` it turns
    // around — which is the same gesture seen from the other end.
    next = "arriving";
  }
  // Every branch above is idempotent — `next` is `phase` on the pass React re-renders for — so
  // this can fire at most once per prop change, and React discards the first pass rather than
  // committing it. `next` is what the caller renders from in *both* passes; the state is only so
  // that the phase the timers advance from agrees with the phase the caller was given.
  if (next !== phase) setPhase(next);

  // Both runs end on a timer derived from the leg plus its slack, and never on `transitionend`
  // (spec §6.3): the app ships WebKit, which has never executed this mechanism, and a transition
  // that silently does not fire would leave the pet frozen half off-screen with no way back. One
  // effect for both runs, so the failsafe firing mid-run *clears* the timer it interrupts instead
  // of racing it — the dependency is the phase, and every transition moves it — and so the timer
  // is cleared on unmount, since the effect owns it.
  useEffect(() => {
    if (next !== "leaving" && next !== "arriving") return;
    const id = window.setTimeout(
      () => setPhase(next === "leaving" ? "out" : "in"),
      legMsRef.current + PHASE_SLACK_MS,
    );
    return () => window.clearTimeout(id);
  }, [next]);

  return { phase: next };
}
