import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { type Config, getConfig, installRuntimeConfig } from "../../../config/index.ts";
import { llmConnections } from "../../../db/schema/index.ts";
import { createSecondaryTenant } from "../../../http/tests/setup.ts";
import { resolveModelRoute } from "../../../llm/index.ts";
import { sdkModelForRoute } from "../../../llm/runtime/invoke.ts";
import { logger } from "../../../logging/index.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
let previous: Config;
beforeAll(async () => {
  context = await createAiSettingsTestServer("workspace-ai-settings-fallback");
  previous = getConfig();
});
afterEach(() => {
  installRuntimeConfig(previous);
});
afterAll(async () => {
  await context?.cleanup();
});

async function settingsWorkspace(label: string) {
  const ws = await createSecondaryTenant(context, label);
  const config = structuredClone(previous);
  config.llm.provider = null;
  config.llm.api_key = "";
  config.llm.fallback_provider = null;
  for (const provider of ["anthropic", "openai"] as const) {
    const entry = config.llm.providers?.[provider];
    if (entry) entry.api_key = "";
  }
  config.tenants[ws.tenantId] = {
    llm: {
      provider: "openai",
      model: "gpt-5.6-sol",
      fallback_provider: "anthropic",
      providers: { openai: { api_key: "sk-workspace-openai" }, anthropic: { api_key: "" } },
    },
  };
  installRuntimeConfig(config);
  const connect = async (name: string, region?: string) => {
    const created = await context.request(
      "POST",
      "",
      { name, kind: "anthropic", api_key: `fixture-${name}`, ...(region ? { region } : {}) },
      ws.admin.apiKey,
    );
    expect(created.status).toBe(201);
    return ((await created.json()) as { id: string }).id;
  };
  return { tenantId: ws.tenantId, connect };
}

async function initFallbacks(route: Awaited<ReturnType<typeof resolveModelRoute>>) {
  const model = sdkModelForRoute(context.db, route) as unknown as {
    ensureInit(): Promise<unknown>;
    fallbacks: { connectionId?: string }[];
  };
  await model.ensureInit();
  return model.fallbacks;
}

function actions(spy: { mock: { calls: unknown[][] } }): Array<string | undefined> {
  return spy.mock.calls.map((call) => (call[0] as { action?: string }).action);
}

describe("settings fallback without a workspace key", () => {
  test("uses the single named connection of the fallback provider", async () => {
    const ws = await settingsWorkspace("fallback-named");
    const id = await ws.connect("Anthropic");
    const warn = spyOn(logger, "warn");
    try {
      const route = await resolveModelRoute(ws.tenantId, context.db);
      expect(route).toMatchObject({
        provider: "openai",
        primary: "gpt-5.6-sol",
        fallback_provider: "anthropic",
        fallback_connection_id: id,
      });
      expect(route.fallback).not.toBe("");
      const fallbacks = await initFallbacks(route);
      expect(fallbacks.map((fallback) => fallback.connectionId)).toEqual([id]);
      expect(actions(warn)).not.toContain("fallback.init_failed");
    } finally {
      warn.mockRestore();
    }
  });

  test("prefers the one connection whose last test passed", async () => {
    const ws = await settingsWorkspace("fallback-tested");
    await ws.connect("Untested");
    const tested = await ws.connect("Tested");
    await context.db
      .update(llmConnections)
      .set({
        last_test_result: {
          model: "claude-sonnet-4-6",
          checks: ["streaming"],
          results: { streaming: true },
          context_tokens: null,
          estimated_usd: null,
          max_output_tokens_per_call: 64,
          suggested_roles: ["chat"],
        },
      })
      .where(eq(llmConnections.id, tested));
    const route = await resolveModelRoute(ws.tenantId, context.db);
    expect(route.fallback_connection_id).toBe(tested);
  });

  test("drops an unusable fallback up front and says so once", async () => {
    const ws = await settingsWorkspace("fallback-none");
    const warn = spyOn(logger, "warn");
    try {
      for (let turn = 0; turn < 3; turn++) {
        const route = await resolveModelRoute(ws.tenantId, context.db, "summarize");
        expect(route).toMatchObject({ fallback: "", fallback_provider: "openai" });
        expect(route.fallback_connection_id).toBeUndefined();
        expect(await initFallbacks(route)).toEqual([]);
      }
      expect(actions(warn).filter((action) => action === "fallback.disabled")).toHaveLength(1);
      expect(actions(warn)).not.toContain("fallback.init_failed");
    } finally {
      warn.mockRestore();
    }
  });

  test("ignores a connection the workspace policy refuses", async () => {
    const ws = await settingsWorkspace("fallback-policy");
    await ws.connect("Refused", "test-eu");
    const config = structuredClone(getConfig());
    const llm = config.tenants[ws.tenantId]?.llm;
    if (!llm) throw new Error("workspace overlay missing");
    llm.connection_policy = { allowlist: [{ region: "test-us" }] };
    installRuntimeConfig(config);
    const route = await resolveModelRoute(ws.tenantId, context.db);
    expect(route).toMatchObject({ fallback: "", fallback_provider: "openai" });
    expect(route.fallback_connection_id).toBeUndefined();
  });
});
