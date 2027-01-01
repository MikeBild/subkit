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
const {
  AiRoleRoutes,
  PilotNotice,
  errorMessage,
  modelsForRole,
  roleGroups,
  roleOptions,
  testedModels,
} = await import("./ai-role-routes");
const { ApiError } = await import("@/api/client");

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

describe("the model list for a role", () => {
  const models = ["claude-opus-5-5", "text-embedding-3-small", "whisper-1", "gpt-5"];

  test("offers only models that can serve the chosen role", () => {
    expect(modelsForRole("chat", "openai", models)).toEqual(["claude-opus-5-5", "gpt-5"]);
    expect(modelsForRole("embeddings", "openai", models)).toEqual(["text-embedding-3-small"]);
    expect(modelsForRole("transcription", "openai", models)).toEqual(["whisper-1"]);
    expect(modelsForRole("embeddings", "anthropic", ["claude-opus-5-5"])).toEqual([]);
  });

  test("keeps unknown models of a custom server for a special role", () => {
    expect(modelsForRole("embeddings", "openai_compatible", ["bge-m3", "claude-opus-5-5"])).toEqual(
      ["bge-m3"],
    );
  });
});

describe("roles grouped by model type", () => {
  test("lists language-model roles first, then embeddings and transcription", () => {
    expect(roleGroups(roleOptions(false))).toEqual([
      { capability: "chat", roles: ["chat", "authoring", "judge", "background", "summarize"] },
      { capability: "embeddings", roles: ["embeddings"] },
      { capability: "transcription", roles: ["transcription"] },
    ]);
  });

  test("the role select names the model type the chosen role needs", () => {
    expect(markup()).toContain(aiRoleCopy.de.capabilityLine(aiRoleCopy.de.capability.chat));
  });

  test("an engine refusal for a model without the capability names role and type", () => {
    const refused = new ApiError(
      422,
      { code: "ai_role_capability_missing", message: "The chosen model cannot serve" },
      null,
    );
    expect(errorMessage(refused, "de", "save", "embeddings")).toBe(
      aiRoleCopy.de.capabilityMissing(
        aiRoleCopy.de.roles.embeddings,
        aiRoleCopy.de.capability.embeddings,
      ),
    );
    expect(errorMessage(refused, "en", "save", "transcription")).toBe(
      "“Transcription” needs a model of type Speech to text. Pick a model that fits.",
    );
  });
});

describe("bug #1789: engine errors reach the reader in their own language", () => {
  const deleted = new ApiError(
    404,
    { code: "not_found", message: "AI connection not found" },
    null,
  );
  const policy = new ApiError(
    409,
    {
      code: "ai_connection_policy_refused",
      message: "The workspace AI policy refuses this connection.",
    },
    null,
  );
  const unknown = [
    new ApiError(502, null, null),
    new ApiError(409, { code: "brand_new_code", message: "Raw engine text" }, null),
    new ApiError(422, { message: "Raw engine text" }, null),
    new TypeError("Failed to fetch"),
  ];

  test("a connection deleted in the meantime says what to do next", () => {
    expect(errorMessage(deleted, "de", "save", "chat")).toBe(
      "Ein gewählter KI-Zugang wurde inzwischen gelöscht. Entferne ihn aus der Liste und wähle einen anderen.",
    );
    expect(errorMessage(deleted, "en", "save", "chat")).toBe(
      "A chosen AI access has been deleted in the meantime. Remove it from the list and choose another one.",
    );
  });

  test("a connection the AI policy refuses says what to do next", () => {
    expect(errorMessage(policy, "de", "save", "chat")).toBe(
      "Die KI-Richtlinie lässt einen gewählten KI-Zugang nicht zu. Entferne ihn aus der Liste und wähle einen anderen.",
    );
    expect(errorMessage(policy, "en", "save", "chat")).toBe(
      "The AI policy does not allow a chosen AI access. Remove it from the list and choose another one.",
    );
  });

  test("an unknown error uses the load and save texts, never the engine text or status", () => {
    for (const locale of ["de", "en"] as const)
      for (const error of unknown) {
        expect(errorMessage(error, locale, "save", "chat")).toBe(aiRoleCopy[locale].saveError);
        expect(errorMessage(error, locale, "load")).toBe(aiRoleCopy[locale].loadError);
      }
  });

  test("a missing resource while loading is not reported as a deleted connection", () => {
    for (const locale of ["de", "en"] as const)
      expect(errorMessage(deleted, locale, "load")).toBe(aiRoleCopy[locale].loadError);
  });

  test("the load and save texts name a next step", () => {
    for (const text of [aiRoleCopy.de.loadError, aiRoleCopy.de.saveError])
      expect(text).toMatch(/Lade die Seite neu|Versuche es erneut/);
    for (const text of [aiRoleCopy.en.loadError, aiRoleCopy.en.saveError])
      expect(text).toMatch(/Reload the page|Try again/);
  });
});
