import { describe, expect, test } from "bun:test";
import { readableModelName, roundedReplyCost, typicalReplyCost } from "./ai-setup.ts";

describe("AI setup helpers", () => {
  test("names models people recognize", () => {
    expect(readableModelName("claude-sonnet-5-5")).toBe("Claude Sonnet 5.5");
    expect(readableModelName("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
    expect(readableModelName("claude-opus-5")).toBe("Claude Opus 5");
    expect(readableModelName("gpt-5.4-mini")).toBe("GPT-5.4 mini");
    expect(readableModelName("gpt-4o-2024-08-06")).toBe("GPT-4o");
    expect(readableModelName("gemini-2.5-flash-lite")).toBe("Gemini 2.5 Flash Lite");
    expect(readableModelName("meta-llama/llama-3.3-70b")).toBe("Llama 3.3 70b");
  });

  test("estimates a typical reply", () => {
    expect(typicalReplyCost(3, 15)).toBeCloseTo(0.018, 6);
    expect(roundedReplyCost(0.0182)).toBe(0.02);
    expect(roundedReplyCost(0.00412)).toBe(0.005);
    expect(roundedReplyCost(0.00001)).toBe(0.001);
    expect(roundedReplyCost(0)).toBe(0);
  });
});
