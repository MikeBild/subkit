import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { _resetConfigForTests } from "../../../config/loader.ts";
import { testEnv } from "../../../test-helpers/determinism/env.ts";
import { LlmAccessMissing } from "../../errors.ts";
import { initializeModel } from "../model-init.ts";

const KEYS = [
  "AI_GATEWAY_API_KEY",
  "AI_GATEWAY_MODEL",
  "LLM_PROVIDER",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
] as const;

const SAVED: Record<string, string | undefined> = {};

function snapshot(): void {
  for (const k of KEYS) SAVED[k] = testEnv[k];
  for (const k of KEYS) delete testEnv[k];
  _resetConfigForTests();
}
function restore(): void {
  for (const k of KEYS) {
    const v = SAVED[k];
    if (v === undefined) delete testEnv[k];
    else testEnv[k] = v;
  }
  _resetConfigForTests();
}

describe("provider resolution — regression for production 500s", () => {
  beforeEach(snapshot);
  afterEach(restore);

  it("hands back a plain string model in gateway mode", async () => {
    testEnv.AI_GATEWAY_API_KEY = "gw-key";
    testEnv.AI_GATEWAY_MODEL = "anthropic/claude-sonnet-4-5";
    const resolved = await initializeModel({
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(resolved.provider).toBe("gateway");
    expect(typeof resolved.model).toBe("string");
  });

  it("supports direct anthropic mode when gateway vars are absent", async () => {
    testEnv.LLM_PROVIDER = "anthropic";
    testEnv.ANTHROPIC_API_KEY = "sk-ant-fake";
    const resolved = await initializeModel({
      defaultModel: "claude-sonnet-4-5",
    });
    expect(resolved.provider).toBe("anthropic");
    expect(typeof resolved.model).toBe("object");
  });

  it("supports direct openai mode when gateway vars are absent", async () => {
    testEnv.LLM_PROVIDER = "openai";
    testEnv.OPENAI_API_KEY = "sk-openai-fake";
    const resolved = await initializeModel({
      defaultModel: "gpt-4.1",
    });
    expect(resolved.provider).toBe("openai");
    expect(typeof resolved.model).toBe("object");
  });

  it("fails loudly when neither gateway nor a provider config is present", async () => {
    await expect(initializeModel()).rejects.toBeInstanceOf(LlmAccessMissing);
  });
});
