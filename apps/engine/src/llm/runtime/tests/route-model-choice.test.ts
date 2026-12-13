import { describe, expect, it } from "bun:test";
import type { ModelRoute } from "../../types.ts";
import { preferRouteTarget, routeOffersModel } from "../role-route.ts";

const settingsRoute: ModelRoute = {
  tenant_id: "t",
  primary: "gpt-5.6-sol",
  provider: "openai",
  fallback: "claude-opus-5-5",
  fallback_provider: "anthropic",
  context_cap: 100_000,
  connection_id: "c-openai",
  fallback_connection_id: "c-anthropic",
};

const namedRoute: ModelRoute = {
  ...settingsRoute,
  targets: [
    { model: "gpt-5.6-sol", provider: "openai", connection_id: "c-openai" },
    { model: "claude-opus-5-5", provider: "anthropic", connection_id: "c-anthropic" },
    { model: "gpt-6.2-astra", provider: "openai", connection_id: "c-openai" },
  ],
};

describe("chat model choice on a route", () => {
  it("offers only the models of the route", () => {
    expect(routeOffersModel(namedRoute, "gpt-6.2-astra")).toBe(true);
    expect(routeOffersModel(namedRoute, "made-up-model")).toBe(false);
    expect(routeOffersModel(settingsRoute, "gpt-5.6-sol")).toBe(true);
    expect(routeOffersModel(settingsRoute, "claude-opus-5-5")).toBe(true);
    expect(routeOffersModel(settingsRoute, "made-up-model")).toBe(false);
    expect(routeOffersModel({ ...settingsRoute, fallback: "" }, "")).toBe(false);
  });

  it("runs the chosen target first and keeps the others as fallbacks", () => {
    const preferred = preferRouteTarget(namedRoute, "gpt-6.2-astra");
    expect(preferred.targets?.map((target) => target.model)).toEqual([
      "gpt-6.2-astra",
      "gpt-5.6-sol",
      "claude-opus-5-5",
    ]);
    expect(preferred.primary).toBe("gpt-6.2-astra");
  });

  it("swaps primary and fallback of a settings route when the fallback is chosen", () => {
    const preferred = preferRouteTarget(settingsRoute, "claude-opus-5-5");
    expect(preferred).toMatchObject({
      primary: "claude-opus-5-5",
      provider: "anthropic",
      fallback: "gpt-5.6-sol",
      fallback_provider: "openai",
      connection_id: "c-anthropic",
      fallback_connection_id: "c-openai",
    });
  });

  it("ignores a model the route does not offer", () => {
    expect(preferRouteTarget(settingsRoute, "made-up-model")).toBe(settingsRoute);
    expect(preferRouteTarget(namedRoute, "made-up-model")).toBe(namedRoute);
    expect(preferRouteTarget(settingsRoute, null)).toBe(settingsRoute);
  });
});
