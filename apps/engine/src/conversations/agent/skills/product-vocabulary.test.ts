import { describe, expect, test } from "bun:test";
import { GERMAN_PRODUCT_VOCABULARY } from "@shared/i18n/conversation-prompts.ts";
import { basePromptFor } from "../../../llm/runtime/context-assembler/base-prompts.ts";
import { suggestionSystemPrompt } from "../../../llm/runtime/suggestion-prompt.ts";
import type { AuthoringPromptHint } from "../../../llm/types.ts";
import { buildTitlePrompt } from "../../title.ts";
import { generateMainAgentSystemPrompt } from "../context.ts";

const SURFACES = ["chat", "web", "mcp", "sk_headless", "sk_interactive"] as const;

describe("German product vocabulary in assembled prompts", () => {
  test("every surface carries the rule in the cached content, not in the volatile block", async () => {
    for (const surface of SURFACES) {
      const rendered = await generateMainAgentSystemPrompt({ surface });
      expect(rendered.content, surface).toContain(GERMAN_PRODUCT_VOCABULARY);
      expect(rendered.volatile ?? "", surface).not.toContain(GERMAN_PRODUCT_VOCABULARY);
    }
  });

  test("an authoring focus keeps the rule out of the volatile block", async () => {
    const hint = {
      mode: "workflow",
      stage: "draft",
      checkpoints: [],
      blocked_by: [],
      next_required_action: null,
      next_suggested_tool: null,
    } as unknown as AuthoringPromptHint;
    const rendered = await generateMainAgentSystemPrompt({
      surface: "sk_interactive",
      authoring_hint: hint,
    });
    expect(rendered.content).toContain(GERMAN_PRODUCT_VOCABULARY);
    expect(rendered.volatile).toContain("AUTHORING FOCUS: WORKFLOW");
    expect(rendered.volatile).not.toContain(GERMAN_PRODUCT_VOCABULARY);
  });

  test("the rule appears exactly once and the prompt is identical across requests", async () => {
    const first = await generateMainAgentSystemPrompt({ surface: "chat" });
    const second = await generateMainAgentSystemPrompt({ surface: "chat" });
    expect(first.content.split(GERMAN_PRODUCT_VOCABULARY).length).toBe(2);
    expect(second.content).toBe(first.content);
  });

  test("the text-only chat prompt carries the rule", async () => {
    const prompt = await basePromptFor("converse", "chat", undefined, undefined, true);
    expect(prompt.content).toContain(GERMAN_PRODUCT_VOCABULARY);
  });

  test("German suggestions and titles carry the rule, English ones do not", () => {
    expect(suggestionSystemPrompt("de")).toContain(GERMAN_PRODUCT_VOCABULARY);
    expect(suggestionSystemPrompt("en")).not.toContain(GERMAN_PRODUCT_VOCABULARY);
    expect(buildTitlePrompt(["x"], "de")).toContain(GERMAN_PRODUCT_VOCABULARY);
    expect(buildTitlePrompt(["x"], "en")).not.toContain(GERMAN_PRODUCT_VOCABULARY);
  });
});
