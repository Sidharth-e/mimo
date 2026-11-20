import { describe, expect, it } from "vitest";
import { compactMessages, MAX_TOOL_ROUNDS } from "./agent";
import type { ChatMessage } from "./store";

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

  it("supports long-running multi-step ceiling", () => {
    expect(MAX_TOOL_ROUNDS).toBeGreaterThanOrEqual(100);
  });
});
