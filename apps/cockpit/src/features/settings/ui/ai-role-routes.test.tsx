import { describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, useContext } from "react";
import { SessionContext } from "@/app/session-context";
import { render } from "@/components/cockpit/patterns/test-utils";
import { aiRoleCopy } from "@/lib/i18n/ai-role-routes";

const session = await import("@/app/session");
mock.module("@/app/session", () => ({
  ...session,
  useSession: () => {
    const value = useContext(SessionContext);
    if (!value) throw new Error("useSession requires SessionGate");
    return value;
  },
}));
const { AiRoleRoutes, PilotNotice, roleOptions, testedModels } = await import("./ai-role-routes");

const TENANT_ID = "00000000-0000-4000-8000-000000000010";
const CONNECTIONS_KEY = ["admin", "settings", "ai-connections", TENANT_ID];
const ROUTES_KEY = ["admin", "settings", "ai-roles", TENANT_ID];

function markup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(CONNECTIONS_KEY, {
    items: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Unternehmensgateway",
        kind: "openai_compatible",
        base_url: "https://gateway-one.example.test/v1",
        has_key: true,
        policy_refusal: null,
        last_test_at: "2026-01-01T00:00:00.000Z",
        last_test_result: {
          model: "team-model-a",
          checks: ["streaming"],
          context_tokens: null,
          estimated_usd: null,
          max_output_tokens_per_call: 32,
          results: { streaming: true },
          suggested_roles: ["chat"],
        },
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        name: "Lokaler Modellserver",
        kind: "ollama",
        base_url: "http://127.0.0.1:11434",
        has_key: false,
        policy_refusal: null,
        last_test_at: null,
        last_test_result: null,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
  });
  client.setQueryData(ROUTES_KEY, {
    items: [
      {
        role: "chat",
        connection_id: "00000000-0000-4000-8000-000000000002",
        model: "local-model",
        kind: "ollama",
      },
      {
        role: "chat",
        connection_id: "00000000-0000-4000-8000-000000000001",
        model: "team-model-a",
        kind: "openai_compatible",
      },
    ],
  });
  if (
    !client.getQueryData(CONNECTIONS_KEY) ||
    !client.getQueryData(ROUTES_KEY) ||
    client.getQueryState(CONNECTIONS_KEY)?.status !== "success" ||
    client.getQueryState(ROUTES_KEY)?.status !== "success"
  )
    throw new Error("Role fixtures were not stored in the query cache");
  return render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        SessionContext.Provider,
        { value: { tenant: { id: TENANT_ID } } as never },
        createElement(AiRoleRoutes, { canWrite: true }),
      ),
    ),
  );
}

describe("AI role routes", () => {
  test("shows saved targets from any connection type in their fallback order", () => {
    const html = markup();
    expect(html).toContain('data-testid="settings-ai-role-routes"');
    expect(html.indexOf("local-model")).toBeLessThan(html.indexOf("team-model-a"));
    expect(html).toContain("Unternehmensgateway");
    expect(html).toContain("Lokaler Modellserver");
  });

  test("keeps a verified model selectable when a connection has no model catalogue", () => {
    expect(
      testedModels({
        id: "00000000-0000-4000-8000-000000000003",
        name: "Gateway",
        kind: "openai_compatible",
        base_url: "https://gateway.example.test/v1",
        has_key: true,
        policy_refusal: null,
        last_test_at: "2026-01-01T00:00:00.000Z",
        last_test_result: {
          model: "custom-model",
          checks: ["streaming"],
          context_tokens: null,
          estimated_usd: null,
          max_output_tokens_per_call: 32,
          results: { streaming: true },
          suggested_roles: ["chat"],
        },
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toEqual(["custom-model"]);
  });

  test("offers the cloud trial role only to the operator workspace", () => {
    expect(roleOptions(false)).not.toContain("pilot");
    expect(roleOptions(true)).toContain("pilot");
    expect(markup()).not.toContain("ai-role-pilot");
  });

  test("names why the cloud trial is off and what to do next", () => {
    const html = render(createElement(PilotNotice, { status: "missing_price", locale: "de" }));
    expect(html).toContain('data-status="missing_price"');
    expect(html).toContain(aiRoleCopy.de.pilotStatus.missing_price);
    expect(render(createElement(PilotNotice, { status: "ready", locale: "en" }))).toContain(
      "On: New workspaces use this model.",
    );
  });
});
