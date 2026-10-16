import { frameOffset, type PetAnimation, type PetManifest } from "./manifest";

export const PET_SCALE = 0.75;
export const ANIMATION_CLASS_PREFIX = "pet-anim-";

export function animationClassName(name: string): string {
  return `${ANIMATION_CLASS_PREFIX}${name}`;
}

/** Percent selector for keyframe `index` of a `frames`-long loop, e.g. 1 of 6 -> "16.6667%". */
function selector(index: number, frames: number): string {
  return `${Number(((index / frames) * 100).toFixed(4))}%`;
}

function position(pet: PetManifest, animation: PetAnimation, index: number): string {
  const { row, column } = frameOffset(pet, animation, index);
  const x = `calc(-${pet.frameWidth}px * var(--pet-scale) * ${column})`;
  const y = `calc(-${pet.frameHeight}px * var(--pet-scale) * ${row})`;
  return `${x} ${y}`;
}

export function petStylesheet(pet: PetManifest, spritesheetUrl: string): string {
  const frameWidth = pet.columns * pet.frameWidth;
  const rules: string[] = [
    `.pet-sprite {
  --pet-scale: ${PET_SCALE};
  width: calc(${pet.frameWidth}px * var(--pet-scale));
  height: calc(${pet.frameHeight}px * var(--pet-scale));
  background-image: url("${spritesheetUrl}");
  background-repeat: no-repeat;
  background-size: calc(${frameWidth}px * var(--pet-scale)) auto;
}`,
  ];

  for (const [name, animation] of Object.entries(pet.animations)) {
    // A zero-length loop is not clock-driven: the frame is chosen externally (gaze is
    // selected by cursor sector, not by a timer), so there is no animation to emit —
    // only a static frame, so the sprite is not blank.
    if (animation.loopMs === 0) {
      rules.push(`.${animationClassName(name)} {
  background-position: ${position(pet, animation, 0)};
}`);
      continue;
    }

    const steps = Array.from(
      { length: animation.frames },
      (_, index) => `  ${selector(index, animation.frames)} { background-position: ${position(pet, animation, index)}; }`,
    ).join("\n");

    rules.push(`.${animationClassName(name)} {
  animation: ${animationClassName(name)} calc(${animation.loopMs}ms * var(--pet-slowdown, 1)) step-end ${animation.iterations ?? "infinite"};
}

@keyframes ${animationClassName(name)} {
${steps}
}`);
  }

  return rules.join("\n\n");
}
