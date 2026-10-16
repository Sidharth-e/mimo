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
  /** A one-shot that has already played and must not replay. */
  suppress?: string | null;
};

export type PetChoice = { name: string; oneShot: boolean };

export function resolvePetAnimation(input: PetInput): PetChoice {
  const spent = input.suppress ?? null;

  if (input.activity === "acting") return { name: "working", oneShot: false };
  if (input.activity === "thinking") return { name: "thinking", oneShot: false };
  if (input.hasPending) return { name: "waiting", oneShot: false };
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
  if (input.travelling) return { name: "run", oneShot: false };
  return { name: "idle", oneShot: false };
}

export type PetSprite = { name: string; flip: boolean };

/**
 * Which row to play for a resolved animation, and whether to mirror the container.
 *
 * **The mirror carries the direction, and it is the only thing that does.** The bundled sheet is
 * drawn predominantly facing *left*, so a left-facing row is mirrored to face right. Spec §8.3
 * rule 2 — "when flipped, play the opposite directional row" — is not applied, and cannot be: it
 * is inherited from a sheet whose directional rows *share* a facing, where swapping the row
 * compensates for the mirror. Here the two would cancel. Both rules together meant the pet faced
 * one way in both directions and moonwalked; the row is therefore fixed per animation and
 * `facesLeft` drives `flip` alone.
 *
 * Measured two independent ways, both over the frames the manifest declares. **(1)** Head band
 * (5-35% of the cell) minus feet band (72-98%), as a fraction of the 192px cell — positive means the
 * head sits right of the feet, so the cat faces right: idle −0.040, runRight **+0.125**, runLeft
 * −0.139, greet −0.032, slump −0.040, waiting −0.045, working −0.042, thinking −0.046, gaze
 * **+0.107**. **(2)** The art's own backpack — warm leather sits on the cat's back, so the leather
 * centroid minus the silhouette centroid runs positive when the cat faces *left*, the opposite
 * convention — and it agrees in sign with (1) on every one of those rows. The sheet therefore faces
 * left on seven of the eight rows in use, which is why `flip` is `!facesLeft` and not `facesLeft`:
 * anchoring on the majority fixes seven rows, where anchoring on `runRight` alone would fix one.
 *
 * Two rows the convention does not fit, recorded rather than papered over:
 * - `alert` is the one row where no choice of `flip` can be right, because the row disagrees with
 *   itself: frame 0 reads left-facing and frames 1-4 right-facing (+0.116, then −0.088 to −0.107, by
 *   the pack measure). The lean measure is unusable *here* rather than merely unhelpful — the row bobs
 *   vertically, so a fixed head/feet band catches the body in different places frame to frame (its
 *   frame 2 has 3402px in the head band and 0 in the feet band; frame 4 the reverse). It needs a
 *   redraw.
 * - `gaze` is a 16-frame turn that spans rows 9-10 — `frameOffset` linearizes across columns, so the
 *   mechanism handles it — and it is unreachable today (`loopMs: 0` takes the static branch).
 *
 * The convention is anchored to the prototype art, not to a rule, so a replacement sheet has to
 * either face left throughout or declare each animation's native facing in the manifest. The
 * latter is the honest long-term shape — it removes this choice instead of re-making it — and is
 * on the carry-forward.
 */
export function resolveSprite(name: string, facesLeft: boolean): PetSprite {
  return { name: name === "run" ? "runLeft" : name, flip: !facesLeft };
}
