import { useEffect, useRef, useState } from "react";
import petJson from "../../assets/pets/mimo/pet.json";
import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp";
import type { GridPoint } from "../../lib/schemas";
import { useAssistantStore } from "../assistant/store";
import { useCursorPosition } from "../assistant/useAssistant";
import { aggregateTone, type Tone } from "../hud/tone";
import { useSystemStats } from "../hud/useSystemStats";
import { PetSprite, usePetStylesheet } from "./PetSprite";
import { resolveLocomotion } from "./locomotion";
import { parsePetManifest } from "./manifest";
import { resolvePetAnimation } from "./state";
import { usePrefersReducedMotion } from "./useReducedMotion";

const pet = parsePetManifest(petJson);

export function Pet() {
  usePetStylesheet(pet, spritesheetUrl);

  const { data: stats } = useSystemStats();
  const cursorMode = useAssistantStore((s) => s.cursorMode);
  const cursorVisible = useAssistantStore((s) => s.cursorVisible);
  const pointer = useAssistantStore((s) => s.pointer);
  const activity = useAssistantStore((s) => s.activity);
  const pending = useAssistantStore((s) => s.pending);
  const talking = useAssistantStore((s) => s.talking);

  const reducedMotion = usePrefersReducedMotion();
  const mode = reducedMotion ? "docked" : cursorMode;

  const { data: liveCursor } = useCursorPosition(cursorVisible && mode === "following");

  const previous = useRef<GridPoint | null>(null);
  const previousTone = useRef<Tone | null>(null);
  const [spent, setSpent] = useState<string | null>(null);

  // The query hands back `undefined` until it has a reading; `resolveLocomotion`
  // distinguishes only "a point" from "no point", so the two collapse to `null`.
  const { target, travelling, facesLeft } = resolveLocomotion({
    mode,
    pointer,
    liveCursor: liveCursor ?? null,
    previous: previous.current,
  });

  const tone = aggregateTone(stats);
  const choice = resolvePetAnimation({
    activity,
    hasPending: pending !== null,
    talking,
    tone,
    previousTone: previousTone.current,
    travelling,
    suppress: spent,
  });

  useEffect(() => {
    previous.current = target;
    previousTone.current = tone;
  }, [target.x, target.y, tone]);

  // `spent` holds a one-shot that has already played, and it clears when that
  // one-shot's *trigger* falls — NOT when the ladder falls through, because the
  // ladder falls through precisely *because* of the suppression. Clearing on the
  // fall-through restarts the animation and replays the one-shot for as long as
  // the trigger holds: greet would re-run about three times across `talking`'s
  // 3000ms instead of once, and a persistent `activity === "error"` would stutter
  // slump every 2440ms — the exact failure `suppress` exists to prevent (spec §10.3).
  // Returning `prev` unchanged while the trigger is still live is also what stops
  // this effect from re-running itself.
  useEffect(() => {
    setSpent((prev) => {
      if (prev === "greet" && talking) return prev;
      if (prev === "slump" && activity === "error") return prev;
      if (prev === "alert" && tone === "warn") return prev;
      return null;
    });
  }, [talking, activity, tone]);

  if (!cursorVisible) return null;

  // Spec §8.3's two flip rules compose: the container is mirrored when the pet faces
  // left (rule 1), and the row played is therefore the *opposite* direction's (rule 2).
  // Mirroring `runRight` is what makes the pet run leftward. Pairing `runLeft` with
  // the mirror would flip it back around and the pet would moonwalk.
  const name = choice.name === "run" ? (facesLeft ? "runRight" : "runLeft") : choice.name;

  return (
    // The rig anchors its **bottom-centre** on the coordinate, not its top-left. This is not
    // cosmetic: the pet's box is `frameHeight × PET_SCALE` — 156px for the bundled sheet —
    // and `HOME_POINT.y` is 950, so a top-left anchor at `top: 95%` puts 114px of a 156px
    // pet below the window's bottom edge. Only the head shows, at rest, on any real display,
    // because `fit_to_primary_monitor` sizes the window to the monitor. `PointerCursor` got
    // away with the same anchor only by being 40px tall.
    // Rejected alternatives, recorded so they are not re-proposed: raising `HOME_POINT.y`
    // fixes the home case alone and leaves the pet clipped whenever the pointer itself is
    // low, in both `follow` and `point_at`; `-translate-y-1/2` (centre anchor) still clips
    // 36px at home and additionally covers the very thing being pointed at, which is the
    // opposite of an indicator's job. Anchoring the feet puts the pet's body *above* the
    // coordinate, so the target stays visible beneath it in every mode.
    // The two-axis pair matters too: `-translate-x-1/2` centres the pet horizontally, so
    // home is centred rather than offset 72px right by the sprite's own width.
    // The flip is unaffected — it lives on `PetSprite`'s own `scaleX(-1)`, not here — and
    // Task 10's panel wrapper is positioned against this rig's box, so it rides along.
    <div
      className="pointer-events-none fixed top-(--y) left-(--x) -translate-x-1/2 -translate-y-full transition-[top,left] ease-out duration-500"
      style={{ "--x": `${target.x / 10}%`, "--y": `${target.y / 10}%` } as React.CSSProperties}
    >
      <PetSprite
        pet={pet}
        animation={name}
        flip={facesLeft}
        // Report only a spent *one-shot*. `slump` is finite on both of its branches,
        // but the hot-machine branch is a steady state (§10.4), so reporting it would
        // set `spent` to "slump" while `choice.oneShot` stays false — the clearing
        // effect above never re-runs, and the stale suppress then swallows the next
        // error's slump entrance until some other one-shot happens to play.
        onAnimationEnd={() => {
          if (choice.oneShot) setSpent(choice.name);
        }}
      />
    </div>
  );
}
