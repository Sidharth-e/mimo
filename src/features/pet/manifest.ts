import { z } from "zod";

export const petAnimationSchema = z.object({
  row: z.number().int().min(0),
  frames: z.number().int().min(1),
  loopMs: z.number().int().min(1),
  iterations: z.number().int().min(1).optional(),
});
export type PetAnimation = z.infer<typeof petAnimationSchema>;

export const petManifestSchema = z.object({
  id: z.string().min(1),
  displayName: z.string().min(1),
  spritesheet: z.string().min(1),
  frameWidth: z.number().int().min(1),
  frameHeight: z.number().int().min(1),
  columns: z.number().int().min(1),
  animations: z.record(z.string(), petAnimationSchema),
});
export type PetManifest = z.infer<typeof petManifestSchema>;

/** Animated when a requested animation is not declared by this pet. */
export const IDLE_FALLBACK = "idle";

export function parsePetManifest(json: unknown): PetManifest {
  return petManifestSchema.parse(json);
}

export function animationAt(pet: PetManifest, name: string): PetAnimation | null {
  return pet.animations[name] ?? null;
}

export function frameOffset(
  pet: PetManifest,
  animation: PetAnimation,
  index: number,
): { row: number; column: number } {
  const linear = animation.row * pet.columns + index;
  return { row: Math.floor(linear / pet.columns), column: linear % pet.columns };
}
