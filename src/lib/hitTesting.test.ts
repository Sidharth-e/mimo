import { beforeEach, describe, expect, it, vi } from "vitest";

const setHitTesting = vi.fn(async (_enabled: boolean) => {});
vi.mock("./tauri", () => ({ setHitTesting: (enabled: boolean) => setHitTesting(enabled) }));

const { claimHitTesting, resetHitTestingClaims } = await import("./hitTesting");

describe("claimHitTesting", () => {
  beforeEach(() => {
    resetHitTestingClaims();
    setHitTesting.mockClear();
  });

  it("takes hits while any owner holds a claim", () => {
    claimHitTesting("bubble", true);
    claimHitTesting("pet", true);
    claimHitTesting("pet", false);
    expect(setHitTesting.mock.calls).toEqual([[true]]);
    claimHitTesting("bubble", false);
    expect(setHitTesting.mock.calls).toEqual([[true], [false]]);
  });

  it("does not re-send an unchanged state", () => {
    claimHitTesting("pet", false);
    claimHitTesting("pet", true);
    claimHitTesting("pet", true);
    expect(setHitTesting.mock.calls).toEqual([[true]]);
  });
});
