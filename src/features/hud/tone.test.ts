import { describe, expect, it } from "vitest";
import { aggregateTone } from "./tone";

const base = { cpuUsage: 10, memoryUsed: 1, memoryTotal: 100, temperature: null };

describe("aggregateTone", () => {
  it("reads ok when nothing is loaded", () => {
    expect(aggregateTone(base)).toBe("ok");
  });

  it("reports the worst axis, not the first", () => {
    expect(aggregateTone({ ...base, cpuUsage: 75, memoryUsed: 95 })).toBe("hot");
  });

  it("drops a null temperature out of the aggregate rather than reading it as 0", () => {
    expect(aggregateTone({ ...base, temperature: null, cpuUsage: 75 })).toBe("warn");
  });

  it("counts a hot temperature that the other axes do not show", () => {
    expect(aggregateTone({ ...base, temperature: 93 })).toBe("hot");
  });

  it("treats absent stats as ok", () => {
    expect(aggregateTone(undefined)).toBe("ok");
  });
});
