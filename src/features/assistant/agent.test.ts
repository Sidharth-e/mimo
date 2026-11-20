import { describe, expect, it } from "vitest";
import {
  buildProgressRecap,
  buildRecoveryCheckpoint,
  callSignature,
  compactMessages,
  formatElapsed,
  MAX_RECOVERY_CYCLES,
  MAX_RUN_DURATION_MS,
  MAX_TOOL_ROUNDS,
} from "./agent";
import { useAssistantStore, type ChatMessage } from "./store";
import { describeToolCall, isCallImportant, requestBatchApproval } from "./tools";

describe("compactMessages", () => {
  it("keeps only the most recent screenshot image", () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "open chrome", images: ["img-0"] },
      { role: "assistant", content: "", tool_calls: [{ function: { name: "click", arguments: { x: 1, y: 2 } } }] },
      { role: "tool", content: "action executed", tool_name: "click" },
      { role: "user", content: "Here is the screenshot you requested.", images: ["img-1"] },
      { role: "assistant", content: "", tool_calls: [{ function: { name: "type_text", arguments: { text: "hi" } } }] },
      { role: "tool", content: "action executed", tool_name: "type_text" },
      { role: "user", content: "Here is the screenshot you requested.", images: ["img-2"] },
    ];

    const compacted = compactMessages(messages, { maxImages: 1, maxMessages: 40 });
    const withImages = compacted.filter((m) => m.images && m.images.length > 0);
    expect(withImages).toHaveLength(1);
    expect(withImages[0].images).toEqual(["img-2"]);
    expect(compacted[1].content).toBe("open chrome");
    expect(compacted[4].content).toBe("[Earlier screenshot omitted]");
  });

  it("preserves system prompt, anchor user goal, and avoids orphaned tool messages on long runs", () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "old turn" },
      { role: "assistant", content: "old reply" },
      { role: "user", content: "current long task", images: ["img-init"] },
    ];

    for (let i = 0; i < 20; i += 1) {
      messages.push({
        role: "assistant",
        content: "",
        tool_calls: [{ function: { name: "click", arguments: { x: i, y: i } } }],
      });
      messages.push({ role: "tool", content: `ok ${i}`, tool_name: "click" });
      messages.push({
        role: "user",
        content: "Here is the screenshot you requested.",
        images: [`img-${i}`],
      });
    }

    const compacted = compactMessages(messages, {
      maxImages: 1,
      maxMessages: 12,
      anchorUserIndex: 3,
    });

    expect(compacted[0]).toEqual({ role: "system", content: "sys" });
    expect(compacted[1].content).toBe("current long task");
    expect(compacted[1].images).toBeUndefined();
    expect(compacted.length).toBeLessThanOrEqual(12);
    expect(compacted[3].role).not.toBe("tool");
    const withImages = compacted.filter((m) => m.images && m.images.length > 0);
    expect(withImages).toHaveLength(1);
    expect(withImages[0].images).toEqual(["img-19"]);
  });

  it("supports 20+ minute long-running multi-step ceiling and recovery", () => {
    expect(MAX_RUN_DURATION_MS).toBeGreaterThanOrEqual(20 * 60_000);
    expect(MAX_TOOL_ROUNDS).toBeGreaterThanOrEqual(1000);
    expect(MAX_RECOVERY_CYCLES).toBeGreaterThanOrEqual(5);
  });

  it("embeds progress recap when compacting long histories", () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "long goal" },
    ];
    for (let i = 0; i < 15; i += 1) {
      messages.push({ role: "assistant", content: `step ${i}` });
      messages.push({ role: "user", content: `obs ${i}` });
    }
    const recap = buildProgressRecap(
      {
        totalSteps: 42,
        recentActions: ["Open app Chrome", "Click at (200, 100)"],
        recentErrors: ["timeout"],
        recoveryCycles: 1,
      },
      125_000,
    );
    const compacted = compactMessages(messages, {
      maxMessages: 10,
      anchorUserIndex: 1,
      progressRecap: recap,
    });
    expect(compacted[2].content).toContain("42 steps completed in 2m 05s");
    expect(compacted[2].content).toContain("Open app Chrome -> Click at (200, 100)");
    expect(compacted[2].content).toContain("timeout");
  });

  it("builds a clean recovery checkpoint preserving goal and fresh screenshot", () => {
    const checkpoint = buildRecoveryCheckpoint({
      systemMessage: { role: "system", content: "sys" },
      goalPrompt: "finish report",
      recap: "[Progress recap]",
      reason: "repeated identical step",
      capture: { imageBase64: "fresh-jpeg", cursor: { x: 400, y: 300 } },
    });
    expect(checkpoint).toHaveLength(3);
    expect(checkpoint[0]).toEqual({ role: "system", content: "sys" });
    expect(checkpoint[1]).toEqual({ role: "user", content: "finish report" });
    expect(checkpoint[2].images).toEqual(["fresh-jpeg"]);
    expect(checkpoint[2].content).toContain("repeated identical step");
    expect(checkpoint[2].content).toContain("x=400, y=300");
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(65_000)).toBe("1m 05s");
  });
});

describe("mouse and multi-step alert helpers", () => {
  it("describes move_mouse and multi-click actions cleanly", () => {
    expect(describeToolCall("move_mouse", { x: 120, y: 340, reason: "Menu" })).toBe(
      "Move mouse to (120, 340) — Menu",
    );
    expect(describeToolCall("click", { x: 50, y: 60, clicks: 3 })).toBe("Triple-click at (50, 60)");
    expect(describeToolCall("click", { x: 50, y: 60, button: "right" })).toBe(
      "Right-click at (50, 60)",
    );
    expect(describeToolCall("click", { x: 50, y: 60, button: "middle" })).toBe(
      "Middle-click at (50, 60)",
    );
  });

  it("flags important steps and resolves multi-step batch approval", async () => {
    expect(isCallImportant("click", { x: 10, y: 10, reason: "Delete item" })).toBe(true);
    expect(isCallImportant("move_mouse", { x: 10, y: 10, reason: "Hover menu" })).toBe(false);

    const steps = [
      { description: "Click at (100, 100) — Focus", important: false },
      { description: "Click at (200, 200) — Delete", important: true },
    ];
    const pendingPromise = requestBatchApproval(steps, "Step 2: mimo wants to run 2 steps");
    const pending = useAssistantStore.getState().pending;
    expect(pending?.steps).toEqual(steps);
    expect(pending?.title).toBe("Step 2: mimo wants to run 2 steps");
    pending?.resolve("allow-all");

    await expect(pendingPromise).resolves.toBe("allow-all");
    expect(useAssistantStore.getState().pending).toBeNull();
  });

  it("buckets nearby click coordinates and ignores reason in callSignature", () => {
    const a = callSignature([
      { function: { name: "click", arguments: { x: 499, y: 819, reason: "Submit Q1" } } },
    ]);
    const b = callSignature([
      { function: { name: "click", arguments: { x: 504, y: 822, reason: "Click submit button" } } },
    ]);
    const c = callSignature([
      { function: { name: "click", arguments: { x: 500, y: 860, reason: "Submit center" } } },
    ]);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
