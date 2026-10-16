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
