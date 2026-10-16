import { describe, expect, it } from "vitest";
import { HOME_POINT } from "../assistant/store";
import { clampPoint, resolveLocomotion } from "./locomotion";

const at = (x: number, y: number) => ({ x, y });

describe("resolveLocomotion", () => {
  it("sends a docked pet home regardless of the pointer", () => {
    const result = resolveLocomotion({
      mode: "docked", pointer: at(100, 100), liveCursor: at(200, 200),
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("follows the live cursor when following", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: at(300, 400),
    });
    expect(result.target).toEqual(at(300, 400));
  });

  it("holds home when the cursor poll returns null", () => {
    const result = resolveLocomotion({
      mode: "following", pointer: null, liveCursor: null,
    });
    expect(result.target).toEqual(HOME_POINT);
  });

  it("falls back home when pinned with no pointer", () => {
    const result = resolveLocomotion({
      mode: "pinned", pointer: null, liveCursor: null,
    });
    expect(result.target).toEqual(HOME_POINT);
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
