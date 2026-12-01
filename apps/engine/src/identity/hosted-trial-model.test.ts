import { afterEach, describe, expect, test } from "bun:test";
import { testEnv } from "../test-helpers/determinism/env.ts";
import { hostedTrialModelConfig } from "./hosted-trial-model.ts";

const keys = [
  "HOSTED_TRIAL_ENABLED",
  "HOSTED_TRIAL_OPENAI_API_KEY",
  "HOSTED_TRIAL_LLM_PROVIDER",
  "HOSTED_TRIAL_LLM_API_KEY",
  "HOSTED_TRIAL_LLM_BASE_URL",
  "HOSTED_TRIAL_LLM_MODEL",
  "HOSTED_TRIAL_MAX_INPUT_TOKENS",
  "HOSTED_TRIAL_MAX_OUTPUT_TOKENS",
  "HOSTED_TRIAL_INPUT_EUR_PER_MILLION",
  "HOSTED_TRIAL_OUTPUT_EUR_PER_MILLION",
] as const;
const previous = Object.fromEntries(keys.map((key) => [key, testEnv[key]]));

afterEach(() => {
  for (const key of keys) {
    const value = previous[key];
    if (value === undefined) delete testEnv[key];
    else testEnv[key] = value;
  }
});

describe("hosted trial model route", () => {
  test("stays disabled until every bounded operator value is present", () => {
    testEnv.HOSTED_TRIAL_ENABLED = "true";
    expect(hostedTrialModelConfig()).toBeNull();
  });

  test("calculates a conservative fixed maximum in EUR", () => {
    Object.assign(testEnv, {
      HOSTED_TRIAL_ENABLED: "true",
      HOSTED_TRIAL_LLM_PROVIDER: "openai",
      HOSTED_TRIAL_LLM_API_KEY: "operator-only-fixture",
      HOSTED_TRIAL_LLM_BASE_URL: "https://api.openai.com/v1",
      HOSTED_TRIAL_LLM_MODEL: "chat-fixture",
      HOSTED_TRIAL_MAX_INPUT_TOKENS: "16000",
      HOSTED_TRIAL_MAX_OUTPUT_TOKENS: "2000",
      HOSTED_TRIAL_INPUT_EUR_PER_MILLION: "2",
      HOSTED_TRIAL_OUTPUT_EUR_PER_MILLION: "8",
    });
    expect(hostedTrialModelConfig()).toMatchObject({
      provider: "openai",
      model: "chat-fixture",
      max_cost_eur: 0.048,
    });
  });

  test("uses the named dedicated OpenAI preset unless explicitly disabled", () => {
    testEnv.HOSTED_TRIAL_OPENAI_API_KEY = "dedicated-fixture";
    expect(hostedTrialModelConfig()).toMatchObject({
      provider: "openai",
      base_url: "https://api.openai.com/v1",
      model: "gpt-5.4-mini-2026-03-17",
      max_input_tokens: 180_000,
      max_output_tokens: 2_048,
    });
    testEnv.HOSTED_TRIAL_ENABLED = "false";
    expect(hostedTrialModelConfig()).toBeNull();
  });
});
