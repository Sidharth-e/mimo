import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import bundledPet from "../../assets/pets/mimo/pet.json";
import { IDLE_FALLBACK, animationAt, frameOffset, parsePetManifest } from "./manifest";

const v2 = {
  id: "mimo-pet",
  displayName: "Mimo",
  spritesheet: "spritesheet.webp",
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  rows: 11,
  animations: {
    idle: { row: 0, frames: 6, loopMs: 5500 },
    greet: { row: 3, frames: 4, loopMs: 700, iterations: 2 },
    gaze: { row: 9, frames: 16, loopMs: 0 },
  },
};

const v1 = {
  id: "v1-pet", displayName: "V1", spritesheet: "spritesheet.webp",
  frameWidth: 192, frameHeight: 208, columns: 8,
  animations: { idle: { row: 0, frames: 6, loopMs: 5500 } },
};

describe("parsePetManifest", () => {
  it("accepts a well-formed manifest", () => {
    expect(parsePetManifest(v2).animations.idle.frames).toBe(6);
  });

  it("accepts loopMs: 0, which is not clock-driven", () => {
    const pet = parsePetManifest(v2);
    expect(pet.animations.gaze.loopMs).toBe(0);
    expect(pet.animations.gaze).toEqual({ row: 9, frames: 16, loopMs: 0 });
  });

  it("rejects frames: 0", () => {
    const bad = { ...v2, animations: { idle: { row: 0, frames: 0, loopMs: 100 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a missing columns field", () => {
    const bad = { ...v2 } as Record<string, unknown>;
    delete bad.columns;
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a non-integer row", () => {
    const bad = { ...v2, animations: { idle: { row: 1.5, frames: 6, loopMs: 100 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects an animation whose last frame runs off a declared sheet", () => {
    // gaze spans rows 9-10, so a sheet declaring 10 rows (0-9) cannot hold it.
    const bad = { ...v2, rows: 10 };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
  });

  it("rejects a pet that does not declare idle, the fallback name", () => {
    // `IDLE_FALLBACK` is what every undeclared animation name resolves to, so a pet without
    // `idle` has no reachable steady state — and the failure is silent: `animationAt` returns
    // null for it too, `PetSprite` still renders a class the stylesheet has no rule for, and the
    // sprite freezes on cell (0,0), which looks like a perfectly good frame. Asserted with and
    // without a declared `rows`, because the check is independent of the sheet's height.
    const bad = { ...v2, animations: { greet: { row: 3, frames: 4, loopMs: 700 } } };
    expect(() => parsePetManifest(bad)).toThrow(ZodError);
    const badWithoutRows = { ...bad } as Record<string, unknown>;
    delete badWithoutRows.rows;
    expect(() => parsePetManifest(badWithoutRows)).toThrow(ZodError);
  });

  it("accepts that same animation when no row count is declared", () => {
    const withoutRows = { ...v2 } as Record<string, unknown>;
    delete withoutRows.rows;
    expect(parsePetManifest(withoutRows).rows).toBeUndefined();
  });
});

describe("animationAt", () => {
  it("returns the animation when declared", () => {
    expect(animationAt(parsePetManifest(v2), "idle")?.row).toBe(0);
  });

  it("returns null for an undeclared animation, so the caller can fall back", () => {
    expect(animationAt(parsePetManifest(v2), "slump")).toBeNull();
  });

  it("names the animation a caller falls back to, and it is always declared", () => {
    expect(IDLE_FALLBACK).toBe("idle");
    expect(animationAt(parsePetManifest(v2), IDLE_FALLBACK)).not.toBeNull();
  });
});

describe("the v1 boundary", () => {
  it("a v1 pet has no gaze and resolves to its idle fallback", () => {
    const pet = parsePetManifest(v1);
    expect(animationAt(pet, "gaze")).toBeNull();
    expect(animationAt(pet, IDLE_FALLBACK)).not.toBeNull();
  });
});

describe("frameOffset", () => {
  it("walks a single-row animation along its row", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.idle, 2)).toEqual({ row: 0, column: 2 });
  });

  it("wraps a 16-frame strip starting at row 9 into row 10", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.gaze, 7)).toEqual({ row: 9, column: 7 });
    expect(frameOffset(pet, pet.animations.gaze, 8)).toEqual({ row: 10, column: 0 });
    expect(frameOffset(pet, pet.animations.gaze, 15)).toEqual({ row: 10, column: 7 });
  });

  it("starts at the animation's own row and column 0", () => {
    const pet = parsePetManifest(v2);
    expect(frameOffset(pet, pet.animations.greet, 0)).toEqual({ row: 3, column: 0 });
  });
});

describe("bundled pet", () => {
  it("declares its sheet's height, so the schema can check it", () => {
    expect(parsePetManifest(bundledPet).rows).toBe(17);
  });

  it("the bundled manifest stays inside its sheet's grid", () => {
    // The schema already checks each animation's last frame against `rows`, but only its
    // *row*. This pins both axes, including the column bound the schema never reads.
    const pet = parsePetManifest(bundledPet);
    for (const animation of Object.values(pet.animations)) {
      const last = frameOffset(pet, animation, animation.frames - 1);
      expect(last.row).toBeLessThan(pet.rows ?? 0);
      expect(last.column).toBeLessThan(pet.columns);
    }
  });

  it("declares every animation the ladder can choose", () => {
    // `resolvePetAnimation` names these (with `run` played as `runLeft`); one the pet does not
    // declare silently falls back to idle, which is how a new pose goes missing unnoticed.
    const pet = parsePetManifest(bundledPet);
    const ladder = [
      "idle", "runLeft", "greet", "alert", "slump", "waiting", "working", "thinking",
      "celebrate", "sleep", "wake", "petted", "tickled", "playLoop", "playSwat", "playTail", "playBall",
    ];
    for (const name of ladder) expect(animationAt(pet, name), name).not.toBeNull();
  });
});
