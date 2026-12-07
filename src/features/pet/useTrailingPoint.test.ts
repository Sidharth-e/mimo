import { describe, expect, it } from "vitest";
import { trailingAt } from "./useTrailingPoint";

const at = (t: number, x: number) => ({ at: t, point: { x, y: 500 } });

describe("trailingAt", () => {
  it("is null with no readings", () => {
    expect(trailingAt([], 1000)).toBeNull();
  });

  it("picks the newest reading at or before the cutoff", () => {
    const history = [at(0, 100), at(100, 200), at(200, 300)];
    expect(trailingAt(history, 150)?.x).toBe(200);
    expect(trailingAt(history, 200)?.x).toBe(300);
  });

  it("falls back to the oldest reading before the delay has elapsed", () => {
    expect(trailingAt([at(500, 100), at(600, 200)], 100)?.x).toBe(100);
  });

  it("reaches the cursor once it has been still for the delay", () => {
    expect(trailingAt([at(0, 100), at(40, 400)], 1000)?.x).toBe(400);
  });
});
