import { describe, expect, test } from "bun:test";
import type { ModelRoute } from "../../llm/types.ts";
import { resolveConversationAttemptRoutes } from "./attempt-route.ts";

describe("conversation attempt routing", () => {
  test("pairs a cross-provider fallback model with its fallback provider", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "claude-haiku-4-5",
      fallback: "gpt-5.6-sol",
      provider: "anthropic",
      fallback_provider: "openai",
      context_cap: 200_000,
    };

    expect(resolveConversationAttemptRoutes(route, "claude-sonnet-4-6")).toEqual([
      { model: "claude-sonnet-4-6", provider: "anthropic" },
      { model: "gpt-5.6-sol", provider: "openai" },
    ]);
  });

  test("an identical legacy model stays a single attempt", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "same",
      fallback: "same",
      provider: "openai",
      fallback_provider: "openai",
      context_cap: 1000,
    };
    expect(resolveConversationAttemptRoutes(route, route.primary)).toEqual([
      { model: "same", provider: "openai" },
    ]);
  });

  test("preserves same-provider fallback routing", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "primary",
      fallback: "fallback",
      provider: "mock",
      fallback_provider: "mock",
      context_cap: 100_000,
    };

    expect(resolveConversationAttemptRoutes(route, route.primary)[1]).toEqual({
      model: "fallback",
      provider: "mock",
    });
  });
});
