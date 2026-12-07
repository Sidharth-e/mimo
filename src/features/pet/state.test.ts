import { describe, expect, it } from "vitest";
import { resolvePetAnimation, resolveSprite, type PetInput } from "./state";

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

  it("waits rather than greets when a confirmation and an answer coincide", () => {
    expect(resolvePetAnimation({ ...calm, hasPending: true, talking: true }).name).toBe("waiting");
  });

  it("greets rather than slumping when an answer and an error coincide", () => {
    expect(resolvePetAnimation({ ...calm, talking: true, activity: "error" }).name).toBe("greet");
  });

  it("slumps on an error even while the machine is hot, and as a one-shot", () => {
    // The error branch sits above the hot branch, so for the same `slump` name the two
    // are distinguishable only by `oneShot` — which is exactly the bit the caller's
    // suppress gate reads to tell an entrance from a steady state.
    expect(resolvePetAnimation({ ...calm, activity: "error", tone: "hot" })).toEqual({
      name: "slump", oneShot: true,
    });
  });

  it("alerts rather than runs on a warn edge while travelling", () => {
    expect(
      resolvePetAnimation({ ...calm, tone: "warn", previousTone: "ok", travelling: true }),
    ).toEqual({ name: "alert", oneShot: true });
  });

  it("runs while travelling on a warn machine that is not on a rising edge", () => {
    // Spec §10.2 row 7's "else idle" is shorthand for the drop-through, not a bar on
    // roaming: §10.3 makes row 7 an entrance that falls through to the rungs below it,
    // and §10.4 names *hot* — not warn — as the tone that stops the pet roaming.
    expect(
      resolvePetAnimation({ ...calm, tone: "warn", previousTone: "warn", travelling: true }).name,
    ).toBe("run");
  });

  it("treats a missing previous tone as a rising edge, so a machine already warm alerts once", () => {
    expect(resolvePetAnimation({ ...calm, tone: "warn", previousTone: null })).toEqual({
      name: "alert", oneShot: true,
    });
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

  it("does not replay a spent error slump, settling into idle", () => {
    const input = { ...calm, activity: "error" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).name).toBe("idle");
  });

  it("flags the error slump as an entrance and the hot slump as a steady state", () => {
    // Same animation, different reason: spec §10.3 names states 4, 5 and 7 as the
    // entrances, and row 6 is not among them.
    expect(resolvePetAnimation({ ...calm, activity: "error" }).oneShot).toBe(true);
    expect(resolvePetAnimation({ ...calm, tone: "hot" }).oneShot).toBe(false);
  });

  it("celebrates a finished run as a one-shot, ahead of the greet that follows it", () => {
    expect(resolvePetAnimation({ ...calm, celebrating: true })).toEqual({
      name: "celebrate", oneShot: true,
    });
    expect(resolvePetAnimation({ ...calm, celebrating: true, talking: true }).name).toBe("celebrate");
  });

  it("keeps a pending confirmation above a celebration", () => {
    expect(resolvePetAnimation({ ...calm, celebrating: true, hasPending: true }).name).toBe("waiting");
  });

  it("sleeps when asleep and standing still", () => {
    expect(resolvePetAnimation({ ...calm, asleep: true })).toEqual({ name: "sleep", oneShot: false });
  });

  it("wakes before anything idle-ish, but not over a confirmation", () => {
    expect(resolvePetAnimation({ ...calm, waking: true })).toEqual({ name: "wake", oneShot: false });
    expect(resolvePetAnimation({ ...calm, waking: true, talking: true }).name).toBe("wake");
    expect(resolvePetAnimation({ ...calm, waking: true, hasPending: true }).name).toBe("waiting");
  });

  it("plays the user's reaction over everything idle-ish, and replays on demand", () => {
    expect(resolvePetAnimation({ ...calm, reaction: "petted" })).toEqual({ name: "petted", oneShot: false });
    expect(resolvePetAnimation({ ...calm, reaction: "tickled", talking: true }).name).toBe("tickled");
    // `suppress` cannot swallow a second pat: the caller, not the ladder, ends a reaction.
    expect(resolvePetAnimation({ ...calm, reaction: "petted", suppress: "petted" }).name).toBe("petted");
  });

  it("keeps a running task above a pat", () => {
    expect(resolvePetAnimation({ ...calm, activity: "acting", reaction: "petted" }).name).toBe("working");
  });

  it("looks at the user while hovered", () => {
    expect(resolvePetAnimation({ ...calm, hovered: true }).name).toBe("waiting");
    expect(resolvePetAnimation({ ...calm, hovered: true, travelling: true }).name).toBe("waiting");
  });

  it("plays only when nothing else wants the pet", () => {
    expect(resolvePetAnimation({ ...calm, playing: "playLoop" }).name).toBe("playLoop");
    expect(resolvePetAnimation({ ...calm, playing: "playLoop", travelling: true }).name).toBe("run");
    expect(resolvePetAnimation({ ...calm, playing: "playLoop", asleep: true }).name).toBe("sleep");
    expect(resolvePetAnimation({ ...calm, playing: "playLoop", talking: true }).name).toBe("greet");
  });

  it("finishes a flight before it sleeps", () => {
    expect(resolvePetAnimation({ ...calm, asleep: true, travelling: true }).name).toBe("run");
  });

  it("cannot suppress the hot slump, which is not an entrance", () => {
    const input = { ...calm, tone: "hot" as const, suppress: "slump" };
    expect(resolvePetAnimation(input).oneShot).toBe(false);
  });
});

describe("the sprite row and its mirror", () => {
  it("does not swap the run row when it mirrors, because that cancels", () => {
    // Pairing a row swap with `scaleX(-1)` renders a left-facing pet in *both* directions and
    // the pet moonwalks when it runs right (it did, on the sheet this one replaced). The row must therefore be the
    // same either way, with `flip` alone carrying the direction. This is the assertion that
    // would have caught it: the previous expression lived in `Pet.tsx`'s JSX, where nothing
    // in this node-environment suite could reach it, and it survived four reviews there.
    expect(resolveSprite("run", false)).toEqual({ name: "runLeft", flip: true });
    expect(resolveSprite("run", true)).toEqual({ name: "runLeft", flip: false });
  });

  it("leaves a non-directional row alone and mirrors it with the direction", () => {
    // The sheet's pose rows are drawn facing left, so the mirror is what turns them right: it
    // is on when the pet travels *right*, not when it travels left. Anchoring this the other
    // way is what left six of the eight rows in use facing backwards.
    expect(resolveSprite("idle", true)).toEqual({ name: "idle", flip: false });
    expect(resolveSprite("slump", false)).toEqual({ name: "slump", flip: true });
  });
});
