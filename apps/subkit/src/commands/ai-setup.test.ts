import { describe, expect, test } from "bun:test";
import type { AiSetup } from "../engine-client/settings.ts";
import { findTarget, modelTable, parseBudget, replyCost } from "./ai-setup.ts";

const A = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const setup: AiSetup = {
  connections: [
    {
      id: A,
      name: "Anthropic",
      kind: "anthropic",
      label: "Anthropic",
      has_key: true,
      status: "ok",
    },
    {
      id: B,
      name: "Azure",
      kind: "azure",
      label: "Azure OpenAI",
      has_key: true,
      status: "unsupported",
    },
  ],
  models: [
    {
      connection_id: A,
      model: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      recommended: true,
      economical: false,
      capable: false,
      price: { input_per_mtok: 2, output_per_mtok: 10, currency: "USD", source: "catalog" },
      typical_reply_cost: 0.012,
    },
  ],
  selection: {
    primary: { connection_id: A, model: "claude-sonnet-5-5" },
    fallback: null,
    role_overrides: [],
  },
  budget: null,
  next_step: "ready",
};

describe("subkit ai models", () => {
  test("marks the chosen model and prices one reply", () => {
    const table = modelTable(setup);
    expect(table).toContain("*  Anthropic  Claude Sonnet 5.5  claude-sonnet-5-5  ~$0.01/reply");
    expect(table).toContain("Azure OpenAI: unsupported");
    expect(replyCost({ ...setup.models[0]!, price: null, typical_reply_cost: null })).toBe(
      "price unknown",
    );
  });

  test("finds listed models and accepts own deployment ids with a provider", () => {
    expect(findTarget(setup, "claude-sonnet-5-5")).toEqual({
      connection_id: A,
      model: "claude-sonnet-5-5",
    });
    expect(findTarget(setup, "my-gpt-deployment", "Azure OpenAI")).toEqual({
      connection_id: B,
      model: "my-gpt-deployment",
    });
    expect(() => findTarget(setup, "unknown")).toThrow("not in the model list");
  });

  test("reads budgets in dollars or none", () => {
    expect(parseBudget("50")).toBe(50);
    expect(parseBudget("$200")).toBe(200);
    expect(parseBudget("none")).toBe(0);
    expect(() => parseBudget("lots")).toThrow();
  });
});
