import { describe, expect, it } from "vitest";
import { evaluateExpression, formatNumber } from "./calc";

describe("evaluateExpression", () => {
  it.each([
    ["300 * 2000", 600000],
    ["300 x 2000", 600000],
    ["300×2000", 600000],
    ["10 ÷ 4", 2.5],
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["-2 ^ 2", -4],
    ["2 ^ 3 ^ 2", 512],
    ["2 ** 10", 1024],
    ["17 % 5", 2],
    ["sqrt(16) + abs(-3)", 7],
    ["max(1, 7, 3)", 7],
    ["round(2 * pi, 2)", 6.28],
    ["1,250 * 4", 5000],
    ["1.5e3 / 3", 500],
  ])("%s = %d", (source, expected) => {
    expect(evaluateExpression(source)).toBeCloseTo(expected, 10);
  });

  it.each(["", "2 +", "alert(1)", "1 / 0", "foo", "(1 + 2", "constructor"])("rejects %j", (source) => {
    expect(() => evaluateExpression(source)).toThrow();
  });
});

describe("formatNumber", () => {
  it("drops float noise and groups thousands", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(600000)).toBe("600,000");
  });
});
