import { describe, expect, it } from "vitest";
import { resolvePetAnimation, type PetInput } from "./state";

const calm: PetInput = {
  activity: "idle", hasPending: false, talking: false,
  tone: "ok", previousTone: "ok", travelling: false,
};

describe("the priority ladder", () => {
  it("idles when nothing is happening", () => {
    expect(resolvePetAnimation(calm).name).toBe("idle");
  });

  it("puts a running tool above everything else", () => {
    const input = { ...calm, activity: "acting" as const, talking: true, tone: "hot" as const };
    expect(resolvePetAnimation(input).name).toBe("working");
  });

  it("puts thinking above a pending confirmation", () => {
    const input = { ...calm, activity: "thinking" as const, hasPending: true };
    expect(resolvePetAnimation(input).name).toBe("thinking");
  });

  it("waits while a confirmation is showing", () => {
    expect(resolvePetAnimation({ ...calm, hasPending: true }).name).toBe("waiting");
  });

  it("greets when an answer lands", () => {
    expect(resolvePetAnimation({ ...calm, talking: true }).name).toBe("greet");
  });

  it("shows greet as a one-shot and waiting as a loop", () => {
    expect(resolvePetAnimation({ ...calm, talking: true }).oneShot).toBe(true);
    expect(resolvePetAnimation({ ...calm, hasPending: true }).oneShot).toBe(false);
  });

  it("slumps on an error", () => {
    expect(resolvePetAnimation({ ...calm, activity: "error" }).name).toBe("slump");
  });

  it("slumps when the machine is hot", () => {
    expect(resolvePetAnimation({ ...calm, tone: "hot", previousTone: "hot" }).name).toBe("slump");
  });

  it("alerts on the rising warn edge only", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "ok" })).toEqual({
      name: "alert", oneShot: true,
    });
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "warn" }).name).toBe("idle");
  });

  it("does not alert again on the way down from hot", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: "hot" }).name).toBe("idle");
  });

  it("runs while travelling", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true }).name).toBe("run");
  });

  it("lets a hot machine outrank travelling, so it stops to slump", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true, tone: "hot" }).name).toBe("slump");
  });

  it("lets talking outrank travelling", () => {
    expect(resolvePetAnimation({ ...calm, travelling: true, talking: true }).name).toBe("greet");
  });
});

describe("one-shots fall through once they have played", () => {
  it("does not replay a spent greet", () => {
    expect(resolvePetAnimation({ ...calm, talking: true, suppress: "greet" }).name).toBe("idle");
  });

  it("falls through past the spent greet to the next rung", () => {
    const input = { ...calm, talking: true, travelling: true, suppress: "greet" };
    expect(resolvePetAnimation(input).name).toBe("run");
  });

  it("does not replay a spent alert, settling into idle", () => {
    const input = { ...calm, tone: "warn" as const, previousTone: "ok" as const, suppress: "alert" };
    expect(resolvePetAnimation(input).name).toBe("idle");
  });

  it("suppresses only the named one-shot, not a different one", () => {
    const input = { ...calm, talking: true, suppress: "alert" };
    expect(resolvePetAnimation(input).name).toBe("greet");
  });

  it("leaves looping states untouched by suppress", () => {
    const input = { ...calm, tone: "hot" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).name).toBe("slump");
  });
});
