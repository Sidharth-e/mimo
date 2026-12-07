import { useEffect } from "react";
import { animationClassName, petStylesheet } from "./keyframes";
import { IDLE_FALLBACK, animationAt, type PetManifest } from "./manifest";

export function usePetStylesheet(pet: PetManifest, spritesheetUrl: string): void {
  useEffect(() => {
    const tag = document.createElement("style");
    tag.dataset.pet = pet.id;
    tag.textContent = petStylesheet(pet, spritesheetUrl);
    document.head.append(tag);
    return () => tag.remove();
  }, [pet, spritesheetUrl]);
}

export function PetSprite({
  pet, animation, flip, onAnimationEnd, onClick,
}: {
  pet: PetManifest;
  animation: string;
  flip: boolean;
  onAnimationEnd?: () => void;
  /**
   * Given only while the pet can be clicked. The rig around it is `pointer-events-none`, so the
   * sprite opts back in itself — and only then, so it never eats a click meant for the bubble.
   */
  onClick?: () => void;
}) {
  // A pet that does not declare the chosen animation idles instead of sitting frozen on a
  // static frame. The fallback is not about avoiding a blank box — an undeclared id yields a
  // class with no rule, so the element falls back to `background-position`'s initial value,
  // cell (row 0, column 0), which is a perfectly valid frame — but about keeping the pet
  // *looping*: without it the pet holds that one cell instead of breathing. `animationAt` is
  // the boundary, and the fallback is *guaranteed* to resolve rather than merely likely to:
  // `petManifestSchema` rejects a pet that does not declare `idle` (Task 1), so `IDLE_FALLBACK`
  // is never itself a miss. Without that schema check this line would hand
  // `animationClassName` a name the stylesheet has no rule for — exactly the frozen-cell case
  // above, and it would resolve silently.
  const resolved = animationAt(pet, animation) ? animation : IDLE_FALLBACK;

  return (
    <div
      aria-hidden="true"
      className={`pet-sprite ${animationClassName(resolved)}`}
      style={{
        transform: flip ? "scaleX(-1)" : undefined,
        pointerEvents: onClick ? "auto" : undefined,
        cursor: onClick ? "pointer" : undefined,
      }}
      onClick={onClick}
      // Only finite animations fire this, so an `infinite` loop never reports itself
      // finished. Finiteness is not the same as being an entrance, though: the
      // hot-machine slump is finite too (§10.4) and is a steady state, so the caller
      // — not this element — decides which names count.
      onAnimationEnd={onAnimationEnd}
    />
  );
}
