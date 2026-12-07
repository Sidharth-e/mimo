import { describe, expect, it } from "vitest";
import { glidePath } from "./glide";
import {
  completePlanStep,
  createPlan,
  detectProgressingCycleAbort,
  detectRepetitionLevel,
  doneGate,
  formatPlanForActor,
  isDuplicateUrlCall,
  isNaturallyRepeatableCall,
  needsPlanner,
  openPlanSteps,
  parsePlannerReply,
  sidelineSide,
  parseJudgeReply,
  parseRecoveryReply,
  parseGeneratorReply,
  replaceOpenSteps,
  completeAllSteps,
} from "./harness";

const call = (name: string, args: Record<string, unknown> = {}) => ({ function: { name, arguments: args } });

describe("detectRepetitionLevel", () => {
  it("warns on a direct repeat and aborts on the fourth identical turn", () => {
    expect(detectRepetitionLevel([], "A")).toBe("none");
    expect(detectRepetitionLevel(["A"], "A")).toBe("warn");
    expect(detectRepetitionLevel(["A", "A"], "A")).toBe("warn");
    expect(detectRepetitionLevel(["A", "A", "A"], "A")).toBe("abort");
  });

  it("warns on an A-B cycle and aborts once it has gone round twice", () => {
    expect(detectRepetitionLevel(["A", "B", "A"], "B")).toBe("warn");
    expect(detectRepetitionLevel(["A", "B", "A", "B", "A"], "B")).toBe("abort");
    expect(detectRepetitionLevel(["A", "B", "C"], "D")).toBe("none");
  });
});

describe("detectProgressingCycleAbort", () => {
  it("tolerates long runs of repeatable actions but not forever", () => {
    expect(detectProgressingCycleAbort(["S", "S", "S", "S", "S"], "S")).toBe(false);
    expect(detectProgressingCycleAbort(["S", "S", "S", "S", "S", "S"], "S")).toBe(true);
    expect(detectProgressingCycleAbort(["A", "B", "A", "B", "A", "B", "A"], "B")).toBe(true);
  });
});

describe("isNaturallyRepeatableCall", () => {
  it("treats scrolling, waiting and arrow keys as progress", () => {
    expect(isNaturallyRepeatableCall(call("scroll", { amount: 3 }))).toBe(true);
    expect(isNaturallyRepeatableCall(call("press_keys", { keys: "Down" }))).toBe(true);
    expect(isNaturallyRepeatableCall(call("press_keys", { keys: "cmd+t" }))).toBe(false);
    expect(isNaturallyRepeatableCall(call("click", { x: 1, y: 1 }))).toBe(false);
  });
});

describe("isDuplicateUrlCall", () => {
  it("blocks reopening or retyping the URL just opened", () => {
    const last = "https://example.com/docs";
    expect(isDuplicateUrlCall(call("open_url", { url: "https://Example.com/docs/" }), last, true)).toBe(true);
    expect(isDuplicateUrlCall(call("open_url", { url: "example.com/docs" }), last, false)).toBe(true);
    expect(isDuplicateUrlCall(call("type_text", { text: "example.com/docs" }), last, true)).toBe(true);
    expect(isDuplicateUrlCall(call("type_text", { text: "example.com/docs" }), last, false)).toBe(false);
    expect(isDuplicateUrlCall(call("open_url", { url: "https://other.com" }), last, true)).toBe(false);
    expect(isDuplicateUrlCall(call("open_url", { url: "https://other.com" }), null, true)).toBe(false);
  });
});

describe("plan", () => {
  it("activates the first step and advances past completed ones", () => {
    let plan = createPlan(["Open Safari", "Search docs", " ", "Copy link"]);
    expect(plan.map((s) => s.status)).toEqual(["active", "pending", "pending"]);
    plan = completePlanStep(plan, 0, "done", "Safari is frontmost");
    expect(plan.map((s) => s.status)).toEqual(["done", "active", "pending"]);
    plan = completePlanStep(plan, 2, "done");
    expect(plan.map((s) => s.status)).toEqual(["done", "active", "done"]);
    expect(openPlanSteps(plan)).toEqual([1]);
    expect(completePlanStep(plan, 9, "done")).toBe(plan);
  });

  it("formats the checklist for the actor", () => {
    const plan = completePlanStep(createPlan(["A", "B"]), 0, "done");
    expect(formatPlanForActor(plan)).toContain("[x] 1. A\n[>] 2. B");
    expect(formatPlanForActor([])).toBe("");
  });

  it("rejects a done claim once when computer work left steps unverified", () => {
    const plan = createPlan(["A", "B"]);
    expect(doneGate({ plan, actedOnComputer: true, alreadyRejected: false })).toBe("reject");
    expect(doneGate({ plan, actedOnComputer: true, alreadyRejected: true })).toBe("accept");
    expect(doneGate({ plan, actedOnComputer: false, alreadyRejected: false })).toBe("accept");
    expect(doneGate({ plan: [], actedOnComputer: true, alreadyRejected: false })).toBe("accept");
  });

  it("skips planning for questions and short commands", () => {
    expect(needsPlanner("open safari")).toBe(false);
    expect(needsPlanner("what is on my screen right now?")).toBe(false);
    expect(needsPlanner("open Safari, search for tauri release notes and save them to Notes")).toBe(true);
  });

  it("parses JSON and numbered-list planner replies", () => {
    expect(parsePlannerReply('Sure: {"steps": ["Open Notes", {"title": "Type it"}]}')).toEqual([
      "Open Notes",
      "Type it",
    ]);
    expect(parsePlannerReply("1. Open Notes\n2) Type it\n- Save")).toEqual(["Open Notes", "Type it", "Save"]);
  });
});

describe("sidelineSide", () => {
  it("waits in its corner and only moves when the work comes to it", () => {
    expect(sidelineSide(null, "right")).toBe("right");
    expect(sidelineSide({ x: 500, y: 500 }, "right")).toBe("right");
    expect(sidelineSide({ x: 900, y: 950 }, "right")).toBe("left");
    expect(sidelineSide({ x: 900, y: 950 }, "left")).toBe("left");
    expect(sidelineSide({ x: 60, y: 900 }, "left")).toBe("right");
  });
});

describe("glidePath", () => {
  it("starts and ends on its endpoints, bends, and stays under half a second", () => {
    const path = glidePath({ x: 100, y: 100 }, { x: 700, y: 400 });
    expect(path.pointAt(0)).toEqual({ x: 100, y: 100 });
    const end = path.pointAt(1);
    expect(end.x).toBeCloseTo(700);
    expect(end.y).toBeCloseTo(400);
    const mid = path.pointAt(0.5);
    expect(Math.abs(mid.y - (100 + (mid.x - 100) * 0.5))).toBeGreaterThan(5);
    expect(path.durationMs).toBeGreaterThanOrEqual(220);
    expect(path.durationMs).toBeLessThanOrEqual(480);
    expect(glidePath({ x: 0, y: 0 }, { x: 3, y: 3 }).durationMs).toBe(0);
  });
});

describe("role replies", () => {
  it("parses judge verdicts and rejects unusable ones", () => {
    expect(parseJudgeReply('{"achieved": false, "missing": "note not saved"}')).toEqual({
      achieved: false,
      missing: "note not saved",
    });
    expect(parseJudgeReply('ok {"achieved": "yes"}')).toEqual({ achieved: true, missing: "" });
    expect(parseJudgeReply('{"verdict": 1}')).toBeNull();
    expect(parseJudgeReply("no json")).toBeNull();
  });

  it("parses recovery advice", () => {
    expect(parseRecoveryReply('{"diagnosis": "dialog open", "steps": ["Press Escape", 3, "Retry"]}')).toEqual({
      diagnosis: "dialog open",
      steps: ["Press Escape", "Retry"],
    });
    expect(parseRecoveryReply('{"steps": []}')).toBeNull();
  });

  it("parses the generator reply", () => {
    expect(parseGeneratorReply('{"response": " Saved it to Notes. "}')).toBe("Saved it to Notes.");
    expect(parseGeneratorReply('{"response": ""}')).toBeNull();
  });

  it("splices a recovery route over the unfinished steps", () => {
    const plan = completePlanStep(createPlan(["A", "B", "C"]), 0, "done");
    const next = replaceOpenSteps(plan, ["Escape the dialog", "Retry B"]);
    expect(next.map((s) => [s.title, s.status])).toEqual([
      ["A", "done"],
      ["Escape the dialog", "active"],
      ["Retry B", "pending"],
    ]);
    expect(replaceOpenSteps(plan, [])).toBe(plan);
    expect(completeAllSteps(next).every((s) => s.status === "done")).toBe(true);
  });
});
