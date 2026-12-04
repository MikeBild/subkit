import { describe, expect, test } from "bun:test";
import {
  SUGGESTION_EXAMPLES,
  SUGGESTION_NEXT_TURN_NUDGE,
} from "@shared/i18n/conversation-prompts.ts";
import { assembleSuggestionPrompt, SUGGESTION_SYSTEM_PROMPT } from "../suggestion-prompt.ts";

describe("assembleSuggestionPrompt", () => {
  test("returns the static system prompt verbatim", () => {
    const out = assembleSuggestionPrompt({ recent_messages: [] });
    expect(out.system).toBe(SUGGESTION_SYSTEM_PROMPT);
  });

  test("forwards the message history with role + content (appends user nudge when tail is assistant)", () => {
    const out = assembleSuggestionPrompt({
      recent_messages: [
        { role: "user", text: "should I commit?" },
        { role: "assistant", text: "Want me to commit and push it?" },
      ],
    });
    expect(out.messages).toEqual([
      { role: "user", content: "should I commit?" },
      { role: "assistant", content: "Want me to commit and push it?" },
      { role: "user", content: "What would I type next?" },
    ]);
  });

  test("respects max_history by keeping the most recent turns", () => {
    const recent: Array<{ role: "user" | "assistant"; text: string }> = Array.from(
      { length: 12 },
      (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        text: `msg-${i}`,
      }),
    );
    const out = assembleSuggestionPrompt({ recent_messages: recent, max_history: 4 });
    expect(out.messages.map((m) => m.content)).toEqual([
      "msg-8",
      "msg-9",
      "msg-10",
      "msg-11",
      "What would I type next?",
    ]);
    expect(out.messages[out.messages.length - 1]!.role).toBe("user");
  });

  test("drops empty / whitespace-only messages, then appends user nudge when tail is assistant", () => {
    const out = assembleSuggestionPrompt({
      recent_messages: [
        { role: "user", text: "" },
        { role: "user", text: "   " },
        { role: "assistant", text: "real" },
      ],
    });
    expect(out.messages).toEqual([
      { role: "assistant", content: "real" },
      { role: "user", content: "What would I type next?" },
    ]);
  });

  test("does NOT append user nudge when tail already ends with user", () => {
    const out = assembleSuggestionPrompt({
      recent_messages: [
        { role: "assistant", text: "Anything else?" },
        { role: "user", text: "list workflows" },
      ],
    });
    expect(out.messages).toEqual([
      { role: "assistant", content: "Anything else?" },
      { role: "user", content: "list workflows" },
    ]);
  });

  test("regression — provider-rejected assistant prefill: messages always end with user", () => {
    const fixtures: Array<Array<{ role: "user" | "assistant"; text: string }>> = [
      [{ role: "assistant", text: "ok" }],
      [
        { role: "user", text: "do x" },
        { role: "assistant", text: "done" },
      ],
      [
        { role: "user", text: "a" },
        { role: "assistant", text: "b" },
        { role: "user", text: "c" },
        { role: "assistant", text: "d" },
      ],
    ];
    for (const recent_messages of fixtures) {
      const out = assembleSuggestionPrompt({ recent_messages });
      expect(out.messages.length).toBeGreaterThan(0);
      expect(out.messages[out.messages.length - 1]!.role).toBe("user");
    }
  });

  test("tail-trims oversized messages with an ellipsis prefix", () => {
    const long = "abcdefghij".repeat(200);
    const out = assembleSuggestionPrompt({
      recent_messages: [{ role: "assistant", text: long }],
      max_chars_per_message: 50,
    });
    const content = out.messages[0]?.content as string;
    expect(typeof content).toBe("string");
    expect(content.startsWith("…")).toBe(true);
    expect(content.length).toBeLessThanOrEqual(51);
  });

  test("a German conversation gets a German language instruction, examples and nudge", () => {
    const out = assembleSuggestionPrompt({
      recent_messages: [
        { role: "user", text: "Teste den Connector" },
        { role: "assistant", text: "Der Connector antwortet." },
      ],
      locale: "de",
    });
    expect(out.system).toContain("write the suggestion in German");
    expect(out.system).toContain(SUGGESTION_EXAMPLES.de.goAhead);
    expect(out.system).not.toContain("'yes' or 'go ahead'");
    expect(out.messages.at(-1)).toEqual({
      role: "user",
      content: SUGGESTION_NEXT_TURN_NUDGE.de,
    });
  });

  test("an English conversation gets an English language instruction", () => {
    const out = assembleSuggestionPrompt({
      recent_messages: [{ role: "assistant", text: "The connector answers." }],
      locale: "en",
    });
    expect(out.system).toContain("write the suggestion in English");
    expect(out.system).toBe(SUGGESTION_SYSTEM_PROMPT);
    expect(out.messages.at(-1)?.content).toBe("What would I type next?");
  });

  test("handles empty input safely", () => {
    const out = assembleSuggestionPrompt({ recent_messages: [] });
    expect(out.messages).toEqual([]);
    expect(out.system.length).toBeGreaterThan(0);
  });
});
