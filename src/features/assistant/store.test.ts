import { beforeEach, describe, expect, it } from "vitest";
import { useAssistantStore } from "./store";

describe("activity", () => {
  beforeEach(() => {
    useAssistantStore.setState({ activity: "idle" });
  });

  // `getInitialState` rather than `getState`: the `beforeEach` above runs before this
  // test too, so asserting `getState().activity` here would only be asserting that the
  // reset worked — it would keep passing if the store's declared default were changed
  // to any value the reset also writes.
  it("defaults to idle", () => {
    expect(useAssistantStore.getInitialState().activity).toBe("idle");
  });

  it("accepts a new activity", () => {
    useAssistantStore.getState().setActivity("acting");
    expect(useAssistantStore.getState().activity).toBe("acting");
  });

  it("returns to idle", () => {
    useAssistantStore.getState().setActivity("error");
    useAssistantStore.getState().setActivity("idle");
    expect(useAssistantStore.getState().activity).toBe("idle");
  });
});

describe("requestedAt", () => {
  // The store is reset to its declared initial state, not to one field: a stamp written by
  // the previous test would otherwise still be sitting there, and every "does not stamp"
  // assertion below would pass because of it.
  beforeEach(() => {
    useAssistantStore.setState(useAssistantStore.getInitialState());
  });

  it("defaults to no request", () => {
    expect(useAssistantStore.getInitialState().requestedAt).toBeNull();
  });

  // Summoning is the hidden -> visible direction: `cursorVisible` starts true, so the first
  // press of `⌃⌥H` hides and the second shows. The second is the one that used to be a
  // no-op, and the one that must leave a stamp (§4.1).
  it("stamps a request when the pet is summoned", () => {
    useAssistantStore.setState({ cursorVisible: false });
    useAssistantStore.getState().toggleCursorVisible();
    const first = useAssistantStore.getState().requestedAt;
    expect(typeof first).toBe("number");
    useAssistantStore.getState().toggleCursorVisible();
    expect(useAssistantStore.getState().requestedAt).toBeGreaterThanOrEqual(first as number);
  });

  // Every action whose resulting state has `cursorVisible` true. The four hotkeys of spec
  // §4.1 plus the two the grep turns up beyond the brief's list (`toggleOpen` on its open
  // branch, `setPointer` on its non-null branch) — a missed site is a silently dead hotkey.
  const showing: [string, () => void][] = [
    ["pointAt", () => useAssistantStore.getState().pointAt({ x: 100, y: 200 })],
    ["dock", () => useAssistantStore.getState().dock()],
    ["toggleFollowMouse", () => useAssistantStore.getState().toggleFollowMouse()],
    [
      "toggleOpen",
      () => {
        useAssistantStore.setState({ open: false });
        useAssistantStore.getState().toggleOpen();
      },
    ],
    ["setPointer", () => useAssistantStore.getState().setPointer({ x: 100, y: 200 })],
  ];

  for (const [name, show] of showing) {
    it(`stamps a request when ${name} shows the pet`, () => {
      show();
      // The guard that this row is a summon at all: without it, a typo in the table would
      // quietly test an action that never shows the pet.
      expect(useAssistantStore.getState().cursorVisible).toBe(true);
      expect(typeof useAssistantStore.getState().requestedAt).toBe("number");
    });
  }

  // `goHome` is one of the grep's non-matches: it clears the pointer and docks without ever
  // writing `cursorVisible`, so the pet ends up hidden and there is nothing to hold.
  it("does not stamp on an action that leaves the pet hidden", () => {
    useAssistantStore.getState().dock();
    const before = useAssistantStore.getState().requestedAt;
    useAssistantStore.getState().goHome();
    expect(useAssistantStore.getState().requestedAt).toBe(before);
  });
});
