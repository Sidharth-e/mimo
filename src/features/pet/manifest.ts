import { z } from "zod";

export const petAnimationSchema = z.object({
  row: z.number().int().min(0),
  frames: z.number().int().min(1),
  loopMs: z.number().int().min(0),
  iterations: z.number().int().min(1).optional(),
});
export type PetAnimation = z.infer<typeof petAnimationSchema>;

export const petManifestSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1),
    spritesheet: z.string().min(1),
    frameWidth: z.number().int().min(1),
    frameHeight: z.number().int().min(1),
    columns: z.number().int().min(1),
    rows: z.number().int().min(1).optional(),
    animations: z.record(z.string(), petAnimationSchema),
  })
  .superRefine((pet, ctx) => {
    // `IDLE_FALLBACK` is what every animation name a pet does not declare resolves to, so a pet
    // without `idle` has no reachable steady state: `animationAt(pet, IDLE_FALLBACK)` returns
    // null, `PetSprite` renders its fallback class anyway, and the sprite freezes on a single
    // valid-looking cell, silently, because a frozen frame is a valid frame. Requiring the key
    // here is what makes the fallback's guarantee real, and it is the check an author swapping
    // in original art most needs. It is independent of `rows` and runs either way.
    if (pet.animations.idle === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["animations", "idle"],
        message: "every pet must declare `idle`, the fallback for unknown animation names",
      });
    }

    // The second check is only possible when the sheet's height is declared; an undeclared
    // height is the spec's own manifest shape (spec §8.2) and must keep parsing. It is a
    // separate early return precisely so it cannot exempt the check above, which needs no
    // geometry to fire.
    if (pet.rows === undefined) return;
    for (const [name, animation] of Object.entries(pet.animations)) {
      const { row } = frameOffset(pet, animation, animation.frames - 1);
      if (row >= pet.rows) {
        ctx.addIssue({
          code: "custom",
          path: ["animations", name],
          message: `runs to row ${row}, past the declared ${pet.rows}-row sheet`,
        });
      }
    }
  });
export type PetManifest = z.infer<typeof petManifestSchema>;

/** Played when a requested animation is not declared by this pet. */
export const IDLE_FALLBACK = "idle";

export function parsePetManifest(json: unknown): PetManifest {
  return petManifestSchema.parse(json);
}

export function animationAt(pet: PetManifest, name: string): PetAnimation | null {
  return pet.animations[name] ?? null;
}

/** `index` must be within `[0, animation.frames)` — callers modulo it; `frames` is carried, not consulted. */
export function frameOffset(
  pet: PetManifest,
  animation: PetAnimation,
  index: number,
): { row: number; column: number } {
  const linear = animation.row * pet.columns + index;
  return { row: Math.floor(linear / pet.columns), column: linear % pet.columns };
}
