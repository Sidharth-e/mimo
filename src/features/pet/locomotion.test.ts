import { describe, expect, it } from "vitest";
import { HOME_POINT } from "../assistant/store";
import { clampPoint, resolveLocomotion } from "./locomotion";

const at = (x: number, y: number) => ({ x, y });

describe("resolveLocomotion", () => {
  it("sends a docked pet home regardless of the pointer", () => {
    const result = resolveLocomotion({
      mode: "docked", pointer: at(100, 100), liveCursor: at(200, 200), previous: null,
    });
    expect(result.target).toEqual(HOME_POINT);
    expect(result.travelling).toBe(false);
  });

  it("follows the live cursor when following", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(300, 400), previous: null,
    });
    expect(result.target).toEqual(at(300, 400));
  });

  it("holds home when the cursor poll returns null", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: null, previous: at(300, 400),
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("falls back home when pinned with no pointer", () => {
    const result = resolveLocomotion({
      mode: "pinned", pointer: null, liveCursor: null, previous: null,
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("calls a long horizontal move travel and reads its direction", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(200, 500), previous: at(100, 500),
    });
    expect(result.travelling).toBe(true);
    expect(result.facesLeft).toBe(false);
  });

  it("faces left when the target is to the left", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(100, 500), previous: at(200, 500),
    });
    expect(result.facesLeft).toBe(true);
  });

  it("is not travelling below the epsilon", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(103, 500), previous: at(100, 500),
    });
    expect(result.travelling).toBe(false);
  });

  it("counts a purely vertical move as travel", () => {
    // The rig transitions on both axes, so a straight-down cursor move still
    // slides the pet across the screen. Reading travel from x alone would pose
    // it idle while it slides — a standing glide, which is the one outcome the
    // run animations exist to prevent.
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(100, 900), previous: at(100, 100),
    });
    expect(result.travelling).toBe(true);
  });
});

describe("clampPoint", () => {
  it("clamps an out-of-range coordinate into the stage", () => {
    expect(clampPoint(at(-40, 1400))).toEqual(at(0, 1000));
  });

  it("leaves an in-range point untouched", () => {
    expect(clampPoint(at(500, 950))).toEqual(at(500, 950));
  });

  it("survives a non-finite coordinate", () => {
    expect(clampPoint(at(Number.NaN, 500))).toEqual(at(0, 500));
  });
});
