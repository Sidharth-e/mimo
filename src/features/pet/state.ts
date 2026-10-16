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
