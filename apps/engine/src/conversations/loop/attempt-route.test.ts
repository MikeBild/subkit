import { describe, expect, test } from "bun:test";
import { preferRouteTarget } from "../../llm/runtime/role-route.ts";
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

  test("a settings fallback resolved to a named connection keeps its connection id", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "gpt-5.6-sol",
      fallback: "claude-sonnet-4-6",
      provider: "openai",
      fallback_provider: "anthropic",
      fallback_connection_id: "anthropic-connection",
      context_cap: 200_000,
    };
    expect(resolveConversationAttemptRoutes(route, route.primary)).toEqual([
      { model: "gpt-5.6-sol", provider: "openai" },
      { model: "claude-sonnet-4-6", provider: "anthropic", connection_id: "anthropic-connection" },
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

  test("uses an eligible tool model for an action when the primary was explicitly tested without tools", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "text-model",
      fallback: "tool-model",
      provider: "openai",
      fallback_provider: "openai",
      context_cap: 100_000,
      targets: [
        { model: "text-model", provider: "openai", text_only: true },
        { model: "tool-model", provider: "openai", text_only: false },
      ],
    };

    expect(resolveConversationAttemptRoutes(route, route.primary, { require_tools: true })).toEqual(
      [{ model: "tool-model", provider: "openai", text_only: false }],
    );
  });

  describe("a model chosen in the chat", () => {
    const route: ModelRoute = {
      tenant_id: "tenant-a",
      primary: "gpt-6.2-astra",
      fallback: "claude-opus-5-5",
      provider: "openai",
      fallback_provider: "anthropic",
      context_cap: 100_000,
      targets: [
        {
          model: "gpt-6.2-astra",
          provider: "openai",
          connection_id: "openai",
          context_cap: 100_000,
        },
        {
          model: "claude-opus-5-5",
          provider: "anthropic",
          connection_id: "anthropic",
          context_cap: 180_000,
        },
      ],
    };

    test("runs first and keeps the other targets as fallback", () => {
      const preferred = preferRouteTarget(route, "claude-opus-5-5");
      expect(preferred).toMatchObject({
        primary: "claude-opus-5-5",
        provider: "anthropic",
        fallback: "gpt-6.2-astra",
        fallback_provider: "openai",
      });
      expect(
        resolveConversationAttemptRoutes(preferred, preferred.primary).map((t) => t.model),
      ).toEqual(["claude-opus-5-5", "gpt-6.2-astra"]);
    });

    test("leaves the route unchanged when the model is not one of its targets", () => {
      expect(preferRouteTarget(route, "gpt-5.6-sol")).toBe(route);
      expect(preferRouteTarget(route, null)).toBe(route);
      expect(preferRouteTarget(route, "gpt-6.2-astra")).toBe(route);
    });
  });
});
