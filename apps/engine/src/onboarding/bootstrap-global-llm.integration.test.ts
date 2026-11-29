import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateText } from "ai";
import { _resetConfigForTests, getConfig, loadConfig } from "../config/loader.ts";
import { apiKeys, runtimeConfigReplicas, tenants } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { buildDefaultRegistry, createApp } from "../http/server.ts";
import { listAiConnections, readAiConnectionForRuntime } from "../llm/persistence/connections.ts";
import { probeModel } from "../llm/runtime/access-probe.ts";
import { resolveModelRoute } from "../llm/runtime/invoke.ts";
import { initializeModel } from "../llm/runtime/model-init.ts";
import { RuntimeConfigCoordinator } from "../runtime-config/coordinator.ts";
import { llmKeySecretName, persistLlmAccess } from "../runtime-config/llm-access.ts";
import {
  getRuntimeConfigState,
  getRuntimeRevision,
  initializeRuntimeConfig,
  prepareRuntimeConfig,
  readSecretVersion,
} from "../runtime-config/service.ts";
import { runWithTestEnv, testEnv } from "../test-helpers/determinism/env.ts";
import { anthropicAnswer, stubProviderHttp } from "../test-helpers/provider-http.ts";
import { _resetRateLimitForTests, run } from "./bootstrap.ts";

let tdb: TestDb;
let configDir: string;
let coordinator: RuntimeConfigCoordinator;

beforeEach(async () => {
  testEnv.MASTER_KEY = "66".repeat(32);
  tdb = await createTestDb("onboarding_bootstrap_global_llm");
  configDir = mkdtempSync(join(tmpdir(), "subkit-bootstrap-global-llm-"));
  _resetConfigForTests();
  await loadConfig({
    env: { DATABASE_URL: tdb.url, NODE_ENV: "test" },
    configPathOverride: join(configDir, "seed.json"),
  });
  coordinator = new RuntimeConfigCoordinator(tdb.db, "test", "bootstrap-global-llm-replica");
  _resetRateLimitForTests();
});

async function startRuntime(env: Record<string, string | undefined>) {
  await runWithTestEnv(env, () => initializeRuntimeConfig(tdb.db, getConfig()));
  await coordinator.start();
}

afterEach(async () => {
  await coordinator.stop();
  _resetConfigForTests();
  rmSync(configDir, { recursive: true, force: true });
  await tdb.cleanup();
});

describe("first-run setup with runtime configuration", () => {
  test("a linked connection follows workspace rotations and refuses a different provider's key", async () => {
    await startRuntime({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "instance-only-fixture" });
    const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
    const { plaintext_token } = await run(tdb.db, { stdout: { write: () => undefined } });
    const transport = stubProviderHttp(() => anthropicAnswer());
    try {
      const created = await app.request("/v1/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: plaintext_token,
          admin_email: "owner@example.test",
          tenant_name: "Workspace fixture",
          llm_provider: "anthropic",
          llm_api_key: "workspace-first-fixture",
        }),
      });
      expect(created.status).toBe(200);
      const owner = (await created.json()) as { tenant_id: string; api_key: string };
      const [connection] = await listAiConnections(tdb.db, owner.tenant_id);
      if (!connection) throw new Error("Expected the named workspace connection");
      const read = () => readAiConnectionForRuntime(tdb.db, owner.tenant_id, connection.id);
      expect(await read()).toMatchObject({ key: "workspace-first-fixture", secretVersion: 1 });
      const patch = await app.request(`/v1/settings/ai/connections/${connection.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${owner.api_key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ api_key: "wrong-location-fixture" }),
      });
      expect(patch.status).toBe(409);
      expect(await patch.json()).toMatchObject({ code: "ai_connection_workspace_credential" });
      expect(transport.calls).toHaveLength(1);
      const changeKey = (provider: "anthropic" | "openai", api_key: string) =>
        persistLlmAccess(tdb.db, {
          tenant_id: owner.tenant_id,
          change: { provider, api_key },
          actor: { tenant_id: owner.tenant_id, actor_type: "system", actor_id: null },
          source: "fixture",
        });
      await changeKey("anthropic", "workspace-second-fixture");
      expect(await read()).toMatchObject({ key: "workspace-second-fixture", secretVersion: 2 });
      await expect(
        readSecretVersion(tdb.db, llmKeySecretName(owner.tenant_id), 1),
      ).rejects.toThrow();
      await changeKey("openai", "workspace-new-provider-fixture");
      expect(await read()).toMatchObject({ key: null });
      expect((await listAiConnections(tdb.db, owner.tenant_id))[0]?.has_key).toBe(false);
      expect(await resolveModelRoute(owner.tenant_id, tdb.db, "converse")).toMatchObject({
        provider: "openai",
      });
    } finally {
      transport.restore();
    }
  });

  test("a provider key seeds encrypted settings only on the first start", async () => {
    await startRuntime({ LLM_PROVIDER: undefined, ANTHROPIC_API_KEY: "sk-ant-bootstrap-test" });
    const state = await getRuntimeConfigState(tdb.db);
    const active = await getRuntimeRevision(tdb.db, state.active_revision);
    const document = active.document as {
      llm?: { providers?: { anthropic?: { api_key?: string } } };
    };
    expect(document.llm?.providers?.anthropic?.api_key).toStartWith("secret://");
    expect(JSON.stringify(active.document)).not.toContain("sk-ant-bootstrap-test");
    expect(getConfig().llm.providers.anthropic.api_key).toBe("sk-ant-bootstrap-test");

    await runWithTestEnv({ ANTHROPIC_API_KEY: "sk-ant-changed-environment" }, () =>
      initializeRuntimeConfig(tdb.db, getConfig()),
    );
    expect(getConfig().llm.providers.anthropic.api_key).toBe("sk-ant-bootstrap-test");
  });

  test("setup keeps its token usable when the revision service has not started", async () => {
    const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
    const { plaintext_token: token } = await run(tdb.db, { stdout: { write: () => undefined } });
    const transport = stubProviderHttp(() => anthropicAnswer());
    const request = () =>
      app.request("/v1/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          admin_email: "ops@example.com",
          tenant_name: "First workspace",
          llm_provider: "anthropic",
          llm_api_key: "sk-ant-awaiting-boot",
        }),
      });
    try {
      expect((await request()).status).toBe(400);
      expect(await tdb.db.select({ id: tenants.id }).from(tenants)).toHaveLength(0);
      expect(await tdb.db.select({ id: apiKeys.id }).from(apiKeys)).toHaveLength(0);
      expect(await (await app.request("/v1/setup")).json()).toMatchObject({ pending: true });
      await startRuntime({ LLM_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined });
      expect((await request()).status).toBe(200);
    } finally {
      transport.restore();
    }
  });
  for (const replaceKey of [false, true])
    test(`a replica outage leaves setup resumable with ${replaceKey ? "a replacement key" : "the same revision"}`, async () => {
      await startRuntime({ LLM_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined });
      const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
      const { plaintext_token: token } = await run(tdb.db, { stdout: { write: () => undefined } });
      const model = probeModel("anthropic")!;
      const transport = stubProviderHttp(() => anthropicAnswer(model));
      const request = (admin_email: string, llm_api_key = "sk-ant-retry-fixture") =>
        app.request("/v1/setup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token,
            admin_email,
            tenant_name: "Resumable setup",
            llm_api_key,
            llm_provider: "anthropic",
          }),
        });
      try {
        await coordinator.pause();
        await tdb.db.delete(runtimeConfigReplicas);
        expect((await request("admin@example.com")).status).toBe(400);
        const staged = await getRuntimeConfigState(tdb.db);
        expect(staged.saved_revision).toBe(staged.active_revision + 1);
        expect(await (await app.request("/v1/setup")).json()).toMatchObject({ pending: true });
        expect(await tdb.db.select({ id: apiKeys.id }).from(apiKeys)).toHaveLength(0);
        await coordinator.start();
        expect((await request("other@example.com")).status).toBe(400);
        const accepted = replaceKey ? "replacement-fixture" : "sk-ant-retry-fixture";
        expect((await request("admin@example.com", accepted)).status).toBe(200);
        const after = await getRuntimeConfigState(tdb.db);
        expect(after.active_revision).toBe(staged.saved_revision + Number(replaceKey));
        expect(getConfig().llm.api_key).toBe(accepted);
        expect(after.saved_revision).toBe(after.active_revision);
        expect(await tdb.db.select({ id: tenants.id }).from(tenants)).toHaveLength(1);
        expect(await tdb.db.select({ id: apiKeys.id }).from(apiKeys)).toHaveLength(1);
        expect((await request("admin@example.com")).status).toBe(410);
      } finally {
        transport.restore();
      }
    });

  for (const [path, earlier] of [
    ["/v1/setup", "empty"],
    ["/v1/bootstrap/complete", "explicit"],
    ["/v1/setup", "provider_key"],
  ] as const) {
    test(`${path} saves the verified model in one revision (initial configuration: ${earlier})`, async () => {
      const existing = earlier === "explicit";
      await startRuntime({
        LLM_PROVIDER: existing ? "openai" : undefined,
        OPENAI_API_KEY: existing ? "sk-instance-fixture" : undefined,
        ANTHROPIC_API_KEY: earlier === "provider_key" ? "sk-ant-earlier-fixture" : undefined,
        ANTHROPIC_MODEL: earlier === "provider_key" ? "claude-haiku-4-5" : undefined,
      });
      const before = await getRuntimeConfigState(tdb.db);
      const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
      expect(await (await app.request("/ready")).json()).toMatchObject({
        llm: earlier === "empty" ? "unconfigured" : "ok",
      });
      const minted = await run(tdb.db, { stdout: { write: () => undefined } });
      const model = earlier === "provider_key" ? "claude-sonnet-4-5" : probeModel("anthropic")!;
      const key = "sk-ant-first-workspace-fixture";
      const sentModels: string[] = [];
      const transport = stubProviderHttp(async (_, request) => {
        sentModels.push(((await request.json()) as { model: string }).model);
        return anthropicAnswer(model);
      });
      try {
        const result = await app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token: minted.plaintext_token,
            admin_email: "ops@example.com",
            tenant_name: "First workspace",
            llm_provider: "anthropic",
            llm_api_key: key,
            ...(earlier === "provider_key" ? { llm_model: model } : {}),
          }),
        });
        expect(result.status).toBe(200);
        const { tenant_id: id } = (await result.json()) as { tenant_id: string };
        expect(transport.calls.map((call) => call.headers["x-api-key"])).toEqual([key]);
        const state = await getRuntimeConfigState(tdb.db);
        expect(state.active_revision).toBe(before.active_revision + 1);
        expect(state.saved_revision).toBe(state.active_revision);
        const revision = await getRuntimeRevision(tdb.db, state.active_revision);
        const document = revision.document as {
          llm: { provider: string; model: string; api_key: string };
          tenants: Record<string, { llm: { api_key: string } }>;
        };
        expect(document.tenants[id]?.llm).toMatchObject({
          provider: "anthropic",
          model,
        });
        expect(document.tenants[id]?.llm.api_key).toStartWith(`secret://tenants.${id}.`);
        expect(JSON.stringify(document)).not.toContain(key);
        const reloaded = await prepareRuntimeConfig(tdb.db, revision);
        expect(reloaded.tenants[id]?.llm).toMatchObject({
          provider: "anthropic",
          model,
          api_key: key,
        });
        if (existing) {
          expect(reloaded.llm.provider).toBe("openai");
          expect(reloaded.llm.providers.openai.api_key).toBe("sk-instance-fixture");
          expect(reloaded.llm.api_key).not.toBe(key);
        } else {
          expect(document.llm).toMatchObject({
            provider: "anthropic",
            model,
          });
          expect(document.llm.api_key).toStartWith("secret://settings.llm.api_key/");
          expect(reloaded.llm.api_key).toBe(key);
          expect(getConfig().llm.providers.anthropic).toMatchObject({ api_key: key, model });
        }
        const route = await resolveModelRoute(id, tdb.db);
        const resolved = await initializeModel({ tenantId: id, defaultModel: route.primary });
        const answer = await generateText({
          model: resolved.model,
          prompt: "Reply with OK.",
          maxRetries: 0,
        });
        expect(answer.text).toBe("OK");
        expect(sentModels).toEqual([model, model]);
        expect(transport.calls.map((call) => call.headers["x-api-key"])).toEqual([key, key]);
        expect(getConfig(id).llm.providers.anthropic).toMatchObject({ api_key: key, model });
        expect(await (await app.request("/ready")).json()).toMatchObject({ llm: "ok" });
      } finally {
        transport.restore();
      }
    });
  }
});
