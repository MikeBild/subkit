import { expect, test } from "bun:test";
import { WORKSPACE_AI_PRESETS } from "@shared/llm-providers.ts";
import { generateText } from "ai";
import { eq } from "drizzle-orm";
import { llmConnections, llmUsage, tenants } from "../db/schema/index.ts";
import { createTestDb } from "../db/tests/setup.ts";
import { buildDefaultRegistry, createApp } from "../http/server.ts";
import { listAiConnections } from "../llm/persistence/connections.ts";
import { readAiRoleRoutes } from "../llm/persistence/role-routes.ts";
import { resolveModelRoute } from "../llm/runtime/invoke.ts";
import { initializeModel } from "../llm/runtime/model-init.ts";
import { workspaceAccessFor } from "../llm/runtime/workspace-access.ts";
import { startBootstrapTestRuntime } from "../test-helpers/bootstrap-runtime.ts";
import { _resetRateLimitForTests, run } from "./bootstrap.ts";

test.each([true, false])(
  "onboards a compatible server and sends the first chat with required authentication %s",
  async (requiresKey) => {
    _resetRateLimitForTests();
    const database = await createTestDb("onboarding-gateway");
    const stop = await startBootstrapTestRuntime(database);
    const model = "deepseek-v4.1-flash";
    const key = requiresKey ? "fixture-gateway-access" : "";
    const calls: string[] = [];
    const catalogModels = [model, "fixture-other-model"];
    const gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        calls.push(path);
        if (request.headers.get("authorization") !== (requiresKey ? `Bearer ${key}` : null))
          return new Response(null, { status: 401 });
        if (path === "/llm/v1/models")
          return Response.json({ data: catalogModels.map((id) => ({ id })) });
        if (path !== "/llm/v1/chat/completions") return new Response(null, { status: 404 });
        const input = await request.json();
        if (input.model !== model) return new Response(null, { status: 404 });
        if (input.stream) {
          const chunk = {
            id: "test-stream",
            created: 1,
            model,
            object: "chat.completion.chunk",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "Gateway answered." },
                finish_reason: null,
              },
            ],
          };
          const usage = {
            ...chunk,
            choices: [],
            usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
          };
          const stream = [chunk, usage].map((part) => `data: ${JSON.stringify(part)}\n\n`).join("");
          return new Response(`${stream}data: [DONE]\n\n`, {
            headers: { "content-type": "text/event-stream" },
          });
        }
        return Response.json({
          id: "test-completion",
          created: 1,
          model,
          object: "chat.completion",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Gateway answered." },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
        });
      },
    });
    try {
      const app = createApp({ db: database.db, registry: buildDefaultRegistry(database.db) });
      const { plaintext_token: token } = await run(database.db, {
        stdout: { write: () => undefined },
      });
      const submit = (llm_api_key: string, llm_preset_id?: string) =>
        app.request("/v1/setup", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": requiresKey ? "203.0.113.11" : "203.0.113.12",
          },
          body: JSON.stringify({
            token,
            admin_email: "owner@example.test",
            tenant_name: "Example workspace",
            llm_provider: "openai_compatible",
            llm_model: model,
            llm_base_url: `http://127.0.0.1:${gateway.port}/llm/v1`,
            llm_api_key,
            ...(llm_preset_id ? { llm_preset_id } : {}),
          }),
        });
      const before = await database.db.select({ id: tenants.id }).from(tenants);
      expect((await submit(key, "other-anthropic")).status).toBe(400);
      expect(await database.db.select({ id: tenants.id }).from(tenants)).toEqual(before);
      expect((await submit("wrong-fixture")).status).toBe(422);
      expect(await database.db.select({ id: tenants.id }).from(tenants)).toEqual(before);
      const response = await submit(key, "deepseek");
      expect(response.status).toBe(200);
      const owner = (await response.json()) as { tenant_id: string; api_key: string };
      const { access } = await workspaceAccessFor(
        database.db,
        {
          id: owner.tenant_id,
          origin: "self_hosted",
        },
        "chat",
      );
      expect(access).toMatchObject({
        configured: true,
        provider: "openai_compatible",
        model,
        own_key: requiresKey,
      });
      const route = await resolveModelRoute(owner.tenant_id, database.db, "converse");
      expect(route.primary).toBe(model);
      const target = route.targets?.[0];
      if (!target?.connection_id) throw new Error("First chat has no gateway connection");
      expect(target.text_only).toBe(false);
      expect((await listAiConnections(database.db, owner.tenant_id))[0]?.name).toBe("DeepSeek");
      const workspaceUsage = () =>
        database.db
          .select({
            flow: llmUsage.flow,
            model: llmUsage.model,
            connection: llmUsage.connection_id,
            input: llmUsage.prompt_tokens,
            output: llmUsage.completion_tokens,
          })
          .from(llmUsage)
          .where(eq(llmUsage.tenant_id, owner.tenant_id));
      const setupUsage = [
        { flow: "capability_test", model, connection: target.connection_id, input: 4, output: 3 },
      ];
      expect(await workspaceUsage()).toEqual(setupUsage);
      expect(
        (await readAiRoleRoutes(database.db, owner.tenant_id)).map((row) => row.role).sort(),
      ).toEqual(["chat", "summarize"]);
      const active = await initializeModel({
        exec: database.db,
        tenantId: owner.tenant_id,
        connectionId: target.connection_id,
        modelOverride: target.model,
      });
      expect(
        (await generateText({ model: active.model, prompt: "First message", maxRetries: 0 })).text,
      ).toBe("Gateway answered.");
      expect(calls).toEqual(Array(3).fill("/llm/v1/chat/completions"));
      const connectInSettings = (modelId?: string) =>
        app.request("/v1/settings/ai/connections", {
          method: "POST",
          headers: { authorization: `Bearer ${owner.api_key}`, "content-type": "application/json" },
          body: JSON.stringify({
            name: "Second server",
            kind: "openai_compatible",
            base_url: `http://127.0.0.1:${gateway.port}/llm/v1`,
            ...(modelId ? { verify_model: modelId } : { discover_model: true }),
            ...(key ? { api_key: key } : {}),
          }),
        });
      const invalid = await connectInSettings("missing-model");
      expect(invalid.status).toBe(422);
      expect(await invalid.json()).toMatchObject({ code: "ai_connection_model_not_found" });
      expect(await workspaceUsage()).toEqual(setupUsage);
      const selection = await connectInSettings();
      expect(selection.status).toBe(422);
      expect(await selection.json()).toMatchObject({
        code: "ai_connection_model_selection_required",
        details: { models: catalogModels, manual_model: false },
      });
      expect(await workspaceUsage()).toEqual(setupUsage);
      expect((await connectInSettings(model)).status).toBe(201);
      const recorded = await workspaceUsage();
      expect(recorded).toHaveLength(2);
      expect(
        recorded.every((entry) => entry.flow === "capability_test" && entry.model === model),
      ).toBe(true);
      expect(new Set(recorded.map((entry) => entry.connection)).size).toBe(2);
      const unchanged = await resolveModelRoute(owner.tenant_id, database.db, "converse");
      expect(unchanged.targets).toEqual(route.targets);
      if (!requiresKey) {
        await database.db
          .update(llmConnections)
          .set({ kind: "openai", base_url: WORKSPACE_AI_PRESETS.openai.defaultBaseUrl })
          .where(eq(llmConnections.id, target.connection_id));
        const direct = await workspaceAccessFor(
          database.db,
          {
            id: owner.tenant_id,
            origin: "self_hosted",
          },
          "chat",
        );
        expect(direct.access.configured).toBe(false);
        expect(direct.setup.missing).toContain("api_key");
      }
    } finally {
      gateway.stop(true);
      await stop();
      await database.cleanup();
    }
  },
);
