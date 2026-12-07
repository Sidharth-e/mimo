import { describe, expect, it } from "vitest";
import type { UiElement, UiSnapshot } from "../../lib/schemas";
import {
  findElements,
  formatEnvironment,
  goalTargetsFrontmost,
  matchElement,
  parseElementId,
  planReflex,
  scrollAmountToward,
} from "./environment";

function el(partial: Partial<UiElement>): UiElement {
  return {
    role: "Button",
    label: "",
    rect: { x0: 100, y0: 100, x1: 140, y1: 120 },
    visible: true,
    scrollHint: null,
    scrollArea: null,
    enabled: true,
    focused: false,
    ...partial,
  };
}

function snap(partial: Partial<UiSnapshot> = {}): UiSnapshot {
  return {
    trusted: true,
    app: "Safari",
    pid: 42,
    window: { title: "Docs", rect: { x0: 0, y0: 30, x1: 1000, y1: 1000 }, minimized: false, fullscreen: false, coverage: 0.95 },
    minimizedWindows: 0,
    elements: [],
    scrollAreas: [],
    truncated: false,
    ...partial,
  };
}

describe("parseElementId", () => {
  it("accepts the forms a model writes", () => {
    expect(parseElementId("e12")).toBe("e12");
    expect(parseElementId("[E12]")).toBe("e12");
    expect(parseElementId(12)).toBe("e12");
    expect(parseElementId("f3")).toBe("f3");
    expect(parseElementId("button")).toBeNull();
  });
});

describe("planReflex", () => {
  it("maximizes a small window once", () => {
    const small = snap({ window: { ...snap().window!, coverage: 0.3 } });
    const reflex = planReflex(small, new Set());
    expect(reflex?.action).toBe("maximize");
    expect(planReflex(small, new Set([reflex!.key]))).toBeNull();
  });

  it("restores a minimized app and leaves fullscreen windows alone", () => {
    expect(planReflex(snap({ window: null, minimizedWindows: 1 }), new Set())?.action).toBe("restore");
    expect(planReflex(snap({ window: { ...snap().window!, coverage: 0.3, fullscreen: true } }), new Set())).toBeNull();
    expect(planReflex(snap(), new Set())).toBeNull();
  });

  it("does nothing without the Accessibility permission", () => {
    expect(planReflex(snap({ trusted: false, window: null, minimizedWindows: 2 }), new Set())).toBeNull();
  });
});

describe("formatEnvironment", () => {
  it("lists visible controls with ids and centers, and hidden ones with a scroll direction", () => {
    const text = formatEnvironment(
      snap({
        elements: [
          el({ label: "Save" }),
          el({ role: "Link", label: "Pricing", visible: false, scrollHint: "down", scrollArea: 0, rect: { x0: 100, y0: 1400, x1: 200, y1: 1420 } }),
        ],
        scrollAreas: [{ x0: 0, y0: 60, x1: 1000, y1: 1000 }],
      }),
    );
    expect(text).toContain('Frontmost app: Safari — "Docs"');
    expect(text).toContain('[e0] Button "Save" @(120,110)');
    expect(text).toContain('[e1] Link "Pricing" scroll down');
    expect(text).toContain("Scrollable areas");
  });

  it("explains a missing permission", () => {
    expect(formatEnvironment(snap({ trusted: false }))).toMatch(/Accessibility permission/);
  });
});

describe("matchElement and findElements", () => {
  it("re-finds an element by role and label, closest to where it was", () => {
    const target = el({ label: "Open", rect: { x0: 100, y0: 500, x1: 140, y1: 520 } });
    const fresh = snap({
      elements: [
        el({ label: "Open", rect: { x0: 100, y0: 100, x1: 140, y1: 120 } }),
        el({ label: "Open", rect: { x0: 100, y0: 300, x1: 140, y1: 320 } }),
        el({ role: "Link", label: "Open", rect: { x0: 100, y0: 500, x1: 140, y1: 520 } }),
      ],
    });
    expect(matchElement(fresh, target)?.index).toBe(1);
    expect(matchElement(fresh, el({ label: "Missing" }))).toBeNull();
  });

  it("ranks exact, visible, interactive matches first", () => {
    const s = snap({
      elements: [
        el({ role: "StaticText", label: "Add to cart now" }),
        el({ label: "Add to cart", visible: false, scrollHint: "down" }),
        el({ label: "add to cart" }),
      ],
    });
    expect(findElements(s, "Add to Cart").map((m) => m.index)).toEqual([2, 1, 0]);
  });
});

describe("scrollAmountToward", () => {
  it("scrolls further for targets further out of view, within bounds", () => {
    const viewport = { x0: 0, y0: 0, x1: 1000, y1: 1000 };
    const near = scrollAmountToward(el({ visible: false, scrollHint: "down", rect: { x0: 0, y0: 1050, x1: 10, y1: 1070 } }), viewport);
    const far = scrollAmountToward(el({ visible: false, scrollHint: "down", rect: { x0: 0, y0: 2500, x1: 10, y1: 2520 } }), viewport);
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThanOrEqual(15);
  });
});

describe("goalTargetsFrontmost", () => {
  it("is true when the goal names the app or points at what is in front", () => {
    expect(goalTargetsFrontmost("in Safari, open the downloads", "Safari")).toBe(true);
    expect(goalTargetsFrontmost("click the blue button in this window", "Notes")).toBe(true);
    expect(goalTargetsFrontmost("open github.com and star mimo", "Code")).toBe(false);
  });
});
