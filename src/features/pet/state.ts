import type { Tone } from "../hud/tone";

export type PetActivity = "idle" | "thinking" | "acting" | "error";

export type PetInput = {
  activity: PetActivity;
  hasPending: boolean;
  talking: boolean;
  tone: Tone;
  /**
   * `null` means no previous reading, which counts as a rising edge: a machine that is
   * already warm when the pet first appears alerts once, because nothing has
   * acknowledged it yet.
   */
  previousTone: Tone | null;
  travelling: boolean;
  /**
   * A run has just finished cleanly. The caller owns this flag and clears it when the
   * celebration ends, so it does not go through `suppress` (greet often follows straight
   * after, and `suppress` holds one name at a time).
   */
  celebrating?: boolean;
  /** The user has been away long enough for the pet to nap where it stands. */
  asleep?: boolean;
  /**
   * The user just came back to a sleeping pet. It wakes where it is before it gets out of the
   * way; the caller holds this for the length of the wake animation.
   */
  waking?: boolean;
  /**
   * The user's reaction animation — `petted` or `tickled` — while it plays. The caller clears it
   * when it ends; it is not a one-shot through `suppress`, because a second click must be able to
   * play it again straight away.
   */
  reaction?: string | null;
  /** The cursor is over the pet: it stops and looks at the user. */
  hovered?: boolean;
  /** A random play animation while the pet is at rest; the caller clears it when it ends. */
  playing?: string | null;
  /** A one-shot that has already played and must not replay. */
  suppress?: string | null;
};

export type PetChoice = { name: string; oneShot: boolean };

export function resolvePetAnimation(input: PetInput): PetChoice {
  const spent = input.suppress ?? null;

  if (input.activity === "acting") return { name: "working", oneShot: false };
  if (input.activity === "thinking") return { name: "thinking", oneShot: false };
  if (input.hasPending) return { name: "waiting", oneShot: false };
  // Not a one-shot: the caller's timer, not `suppress`, ends it, and the row rests on its last,
  // awake frame if the timer outlasts it.
  if (input.waking) return { name: "wake", oneShot: false };
  if (input.reaction) return { name: input.reaction, oneShot: false };
  if (input.celebrating) return { name: "celebrate", oneShot: true };
  if (input.talking && spent !== "greet") return { name: "greet", oneShot: true };
  if (input.activity === "error" && spent !== "slump") return { name: "slump", oneShot: true };
  if (input.tone === "hot") return { name: "slump", oneShot: false };
  if (
    input.tone === "warn" &&
    input.previousTone !== "warn" &&
    input.previousTone !== "hot" &&
    spent !== "alert"
  ) {
    return { name: "alert", oneShot: true };
  }
  // Hovered, the pet is held still by the caller, so this sits above travelling only for the one
  // render a leg might still be finishing on. The `waiting` row is the look-at-the-viewer pose.
  if (input.hovered) return { name: "waiting", oneShot: false };
  if (input.travelling) return { name: "run", oneShot: false };
  if (input.asleep) return { name: "sleep", oneShot: false };
  if (input.playing) return { name: input.playing, oneShot: false };
  return { name: "idle", oneShot: false };
}

export type PetSprite = { name: string; flip: boolean };

/**
 * Which row to play for a resolved animation, and whether to mirror the container.
 *
 * **The mirror carries the direction, and it is the only thing that does.** Every row of the
 * bundled sheet is drawn facing *left* (`scripts/pet/build_sheet.py` packs them that way), so a
 * row is mirrored to face right and `flip` is `!facesLeft`. The sheet has one travel row,
 * `runLeft`; there is no `runRight` to swap to, and there must not be one: swapping the row *and*
 * mirroring cancel, and the pet moonwalks.
 *
 * A replacement sheet has to keep that convention — every row facing left — or declare each
 * animation's native facing in the manifest.
 */
export function resolveSprite(name: string, facesLeft: boolean): PetSprite {
  return { name: name === "run" ? "runLeft" : name, flip: !facesLeft };
}
