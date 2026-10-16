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
 * `flip` is spec §8.3 rule 1, and it is the load-bearing one: the container is mirrored when
 * the pet faces left, and that mirror is what makes a right-facing run cycle read as a
 * leftward one.
 *
 * **The row must not change with direction, which is a departure from rule 2 as written.** Rule
 * 2 — "when flipped, play the opposite directional row" — is correct for the sheet it was
 * inherited from, where the directional rows *share* a facing, so swapping the row compensates
 * for the mirror. The bundled sheet is not built that way: its `runRight` row is drawn facing
 * right and its `runLeft` row facing left. Measured from the alpha silhouette (head band vs
 * feet band, as a fraction of a 192px cell): row 1 leans +0.077 right across 8/8 frames, row 2
 * leans −0.081 across 0/8 — so each row faces the direction it is named for. Pairing a row swap
 * with the mirror therefore cancels, and both directions rendered a left-facing pet: running
 * right moonwalked. Fixing the row and letting `facesLeft` alone drive the mirror is correct
 * for this sheet and for any sheet whose run row faces right, which also makes it the safer
 * convention for a replacement sheet — only one right-facing run cycle is needed.
 *
 * What this does *not* resolve: the sheet's non-run rows are drawn facing left (idle −0.050,
 * greet −0.029, slump −0.083, waiting −0.041, working −0.037, thinking −0.033), so `flip`
 * mirrors them the opposite way from the run rows. That is a property of the prototype art
 * rather than of this function, and it is recorded for the art decision rather than decided
 * here — see the carry-forward.
 */
export function resolveSprite(name: string, facesLeft: boolean): PetSprite {
  return { name: name === "run" ? "runRight" : name, flip: facesLeft };
}
