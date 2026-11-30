import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { getConfig, installRuntimeConfig } from "../../../config/index.ts";
import {
  auditLog,
  conversationMessages,
  llmUsage,
  runtimeSecretVersions,
} from "../../../db/schema/index.ts";
import { createSecondaryTenant } from "../../../http/tests/setup.ts";
import { logRing } from "../../../observability/log-ring.ts";
import { readSecretVersion, revokeSecretVersion } from "../../../runtime-config/index.ts";

import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

const canary = "ai-connection-regression-key";
let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
beforeAll(async () => {
  context = await createAiSettingsTestServer("named-ai-connections");
});
afterAll(async () => {
  await context?.cleanup();
});

describe("named AI connections", () => {
  test("isolates named connections and their encrypted keys by workspace", async () => {
    const other = await createSecondaryTenant(context, "ai-connections");
    const input = {
      name: "Company gateway",
      kind: "openai_compatible",
      base_url: "https://model.example.test/v1",
      api_key: canary,
    };
    const created = await context.request("POST", "", input);
    expect(created.status).toBe(201);
    const serialized = await created.text();
    expect(serialized).not.toContain(canary);
    const connection = JSON.parse(serialized) as { id: string; has_key: boolean };
    expect(connection.has_key).toBe(true);

    const keys = await context.db
      .select()
      .from(runtimeSecretVersions)
      .where(eq(runtimeSecretVersions.tenant_id, context.tenantId));
    const key = keys.find((candidate) => candidate.name.includes(connection.id));
    expect(key).toBeDefined();
    if (!key) return;
    expect(JSON.stringify(key)).not.toContain(canary);
    expect(await readSecretVersion(context.db, key.name, key.version)).toBe(canary);
    await expect(revokeSecretVersion(context.db, key)).rejects.toThrow(
      "in use by an AI connection",
    );

    const list = await context.request("GET");
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ items: [connection] });
    const otherList = await context.request("GET", "", undefined, other.admin.apiKey);
    expect(await otherList.json()).toEqual({ items: [] });
    expect((await context.request("POST", "", input, other.member.apiKey)).status).toBe(403);
    expect(
      (await context.request("DELETE", `/${connection.id}`, undefined, other.admin.apiKey)).status,
    ).toBe(404);

    expect((await context.request("POST", "", { ...input, name: "company gateway" })).status).toBe(
      409,
    );
    expect((await context.request("DELETE", `/${connection.id}`)).status).toBe(200);
    await expect(readSecretVersion(context.db, key.name, key.version)).rejects.toThrow(
      "missing or revoked",
    );
    const log = await context.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.resource_id, connection.id));
    expect(log.map((entry) => entry.action)).toEqual(["settings.changed", "settings.changed"]);
    expect(JSON.stringify(log)).not.toContain(canary);
  });

  test("edits preserve tenant ownership and rotate or revoke the key atomically", async () => {
    const other = await createSecondaryTenant(context, "edit-ai-connections");
    const input = {
      name: "Rotation",
      kind: "openai_compatible",
      base_url: "https://first.example.test/v1",
      api_key: canary,
    };
    const { id } = (await (await context.request("POST", "", input)).json()) as { id: string };
    const key = `tenants.${context.tenantId}.settings.llm.connections.${id}.api_key`;
    const patch = (changes: unknown, actor?: string) =>
      context.request("PATCH", `/${id}`, changes, actor);
    expect((await patch({ name: "Other owner" }, other.admin.apiKey)).status).toBe(404);
    expect((await patch({ api_key: null }, other.member.apiKey)).status).toBe(403);
    expect((await patch({})).status).toBe(400);
    expect((await patch({ kind: "openai" })).status).toBe(400);
    expect((await patch({ base_url: null })).status).toBe(422);
    const provider = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        if (
          new URL(req.url).pathname !== "/public/models" &&
          req.headers.get("authorization") !== "Bearer second-regression-key"
        ) {
          return new Response(null, { status: 401 });
        }
        return Response.json({ data: [{ id: "fixture" }] });
      },
    });
    try {
      const endpoint = new URL("/v1", provider.url).href;
      expect((await patch({ base_url: endpoint })).status).toBe(422);
      expect((await patch({ name: "Renamed" })).status).toBe(200);
      const duplicate = await context.request("POST", "", { name: "Occupied", kind: "openai" });
      expect(duplicate.status).toBe(201);
      expect(
        (await patch({ name: "occupied", base_url: endpoint, api_key: "second-regression-key" }))
          .status,
      ).toBe(409);
      expect((await patch({ base_url: endpoint, api_key: "discarded" })).status).toBe(422);
      expect(
        (await patch({ base_url: new URL("/public", provider.url).href, api_key: "discarded" }))
          .status,
      ).toBe(422);
      expect(await readSecretVersion(context.db, key, 1)).toBe(canary);
      const rotated = await patch({ base_url: endpoint, api_key: "second-regression-key" });
      expect(rotated.status).toBe(200);
      const body = await rotated.text();
      expect(body).not.toContain("second-regression-key");
      expect(JSON.parse(body)).toMatchObject({
        id,
        name: "Renamed",
        base_url: endpoint,
        has_key: true,
      });
      await expect(readSecretVersion(context.db, key, 1)).rejects.toThrow("missing or revoked");
      expect(await readSecretVersion(context.db, key, 2)).toBe("second-regression-key");
      expect(await (await patch({ api_key: null })).json()).toMatchObject({ id, has_key: false });
      await expect(readSecretVersion(context.db, key, 2)).rejects.toThrow("missing or revoked");
      const log = await context.db.select().from(auditLog).where(eq(auditLog.resource_id, id));
      expect(JSON.stringify(log)).not.toContain("second-regression-key");
    } finally {
      await provider.stop(true);
    }
  });

  test("accepts remote cleartext and refuses inline credentials", async () => {
    const input = { name: "Unsafe gateway", kind: "openai_compatible" };
    expect(
      (await context.request("POST", "", { ...input, base_url: "http://model.example.test/v1" }))
        .status,
    ).toBe(201);
    expect(
      (
        await context.request("POST", "", {
          ...input,
          base_url: "https://user:password@model.example.test/v1",
        })
      ).status,
    ).toBe(400);
  });

  test("loads models with the connection key and rejects redirects", async () => {
    const requests: { path: string; key: string | null }[] = [];
    const provider = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        requests.push({ path: url.pathname, key: req.headers.get("authorization") });
        if (url.pathname === "/redirect/models")
          return Response.redirect(new URL("/v1/models", url));
        return Response.json({ data: [{ id: "model-a" }, { id: "model-a" }, { id: "model-b" }] });
      },
    });
    const create = async (prefix: string) => {
      const response = await context.request("POST", "", {
        name: `Fixture ${prefix}`,
        kind: "openai_compatible",
        base_url: new URL(`/${prefix}`, provider.url).href,
        api_key: canary,
      });
      expect(response.status).toBe(201);
      const data = (await response.json()) as { id: string };
      return data.id;
    };
    try {
      const direct = await create("v1");
      const models = await context.request("GET", `/${direct}/models`);
      expect(models.status).toBe(200);
      expect(await models.json()).toEqual({ models: ["model-a", "model-b"] });
      const redirect = await create("redirect");
      expect((await context.request("GET", `/${redirect}/models`)).status).toBe(502);
      expect(requests).toEqual([
        { path: "/v1/models", key: `Bearer ${canary}` },
        { path: "/redirect/models", key: `Bearer ${canary}` },
      ]);
    } finally {
      await provider.stop(true);
    }
  });

  test("reads Ollama details for just the requested model without a generation", async () => {
    const calls: Array<{ path: string; method: string; body: unknown; key: string | null }> = [];
    const provider = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        const body = req.method === "POST" ? await req.json() : null;
        calls.push({ path, method: req.method, body, key: req.headers.get("authorization") });
        if (path === "/proxy/api/tags")
          return Response.json({ models: [{ name: "family/model:latest" }] });
        if (path === "/proxy/api/ps")
          return Response.json({ models: [{ name: "family/model:latest", context_length: 2048 }] });
        if (path !== "/proxy/api/show" || body?.model !== "family/model:latest")
          return new Response(null, { status: 404 });
        return Response.json({
          capabilities: ["completion", "tools"],
          model_info: { "general.architecture": "arch", "arch.context_length": 8192 },
          template: "private-model-template",
        });
      },
    });
    try {
      const created = await context.request("POST", "", {
        name: "Ollama fixture",
        kind: "ollama",
        base_url: new URL("/proxy/v1/", provider.url).href,
        api_key: canary,
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const suffix = `/${id}/models`;
      const model = "family/model:latest";
      expect(await (await context.request("GET", suffix)).json()).toEqual({ models: [model] });
      const response = await context.request("GET", `${suffix}?model=${encodeURIComponent(model)}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        models: [model],
        details: {
          model,
          context_tokens: 8192,
          advertised_tools: true,
          advertised_embeddings: false,
          pricing: null,
        },
      });
      expect((await context.request("GET", `${suffix}?model=no-such-model`)).status).toBe(404);
      expect((await context.request("GET", `${suffix}?model=%00`)).status).toBe(400);
      const preview = await context.request("POST", `/${id}/test`, { model });
      expect(preview.status).toBe(200);
      expect(await preview.json()).toMatchObject({
        context_tokens: 2048,
        model_max_context_tokens: 8192,
        results: null,
      });
      expect(calls).toEqual([
        { path: "/proxy/api/tags", method: "GET", body: null, key: `Bearer ${canary}` },
        { path: "/proxy/api/show", method: "POST", body: { model }, key: `Bearer ${canary}` },
        {
          path: "/proxy/api/show",
          method: "POST",
          body: { model: "no-such-model" },
          key: `Bearer ${canary}`,
        },
        { path: "/proxy/api/show", method: "POST", body: { model }, key: `Bearer ${canary}` },
        { path: "/proxy/api/ps", method: "GET", body: null, key: `Bearer ${canary}` },
      ]);
    } finally {
      await provider.stop(true);
    }
  });

  test("previews without generation and checks actual OpenAI-compatible responses", async () => {
    const generated: string[] = [];
    const provider = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (req.headers.get("authorization") !== `Bearer ${canary}`)
          return new Response(null, { status: 401 });
        if (url.pathname === "/v1/models")
          return Response.json({ data: [{ id: "fixture-chat", context_length: 8192 }] });
        if (url.pathname === "/api/show")
          return Response.json({
            model_info: { "general.architecture": "arch", "arch.context_length": 32768 },
          });
        if (url.pathname === "/api/ps")
          return Response.json({
            models: generated.length ? [{ name: "fixture-chat:latest", context_length: 4096 }] : [],
          });
        if (url.pathname !== "/v1/chat/completions") return new Response(null, { status: 404 });
        const body = await req.json();
        if (body.stream) {
          generated.push("streaming");
          if (body.tools !== undefined || body.tool_choice !== undefined) {
            return Response.json(
              { error: { message: "Tool calling is unavailable" } },
              { status: 400 },
            );
          }
          const chunk = {
            id: "part",
            object: "chat.completion.chunk",
            created: 1,
            model: "fixture-chat",
            choices: [
              { index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null },
            ],
          };
          return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
            headers: { "content-type": "text/event-stream" },
          });
        }
        const tools = Array.isArray(body.tools);
        generated.push(tools ? "tools" : "strict_json");
        if (!tools && body.response_format?.json_schema?.strict !== true)
          return new Response(null, { status: 400 });
        const message = tools
          ? { role: "assistant", content: "I cannot use tools." }
          : { role: "assistant", content: '{"ok":true}' };
        return Response.json({
          id: "answer",
          object: "chat.completion",
          created: 1,
          model: "fixture-chat",
          choices: [{ index: 0, message, finish_reason: "stop" }],
          usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
        });
      },
    });
    try {
      const created = await context.request("POST", "", {
        kind: "openai_compatible",
        name: "Capability fixture",
        base_url: new URL("/v1", provider.url).href,
        api_key: canary,
      });
      const { id } = (await created.json()) as { id: string };
      const check = (args: Record<string, unknown>) =>
        context.request("POST", `/${id}/test`, { model: "fixture-chat", ...args });
      const preview = await check({});
      expect(preview.status).toBe(200);
      expect(await preview.json()).toMatchObject({
        context_tokens: 8192,
        estimated_usd: null,
        results: null,
      });
      expect((await check({ run: true })).status).toBe(422);
      expect(generated).toEqual([]);
      const other = await createSecondaryTenant(context, "capability-scope");
      expect(
        (
          await context.request(
            "POST",
            `/${id}/test`,
            { model: "fixture-chat", run: true, allow_unknown_cost: true },
            other.admin.apiKey,
          )
        ).status,
      ).toBe(404);
      const tested = await check({ run: true, allow_unknown_cost: true });
      expect(tested.status).toBe(200);
      expect(await tested.json()).toMatchObject({
        results: { streaming: true, tools: false, strict_json: true },
        suggested_roles: ["summarize", "chat", "judge"],
      });
      expect(generated).toEqual(["streaming", "tools", "strict_json"]);
      const rows = await context.db
        .select()
        .from(llmUsage)
        .where(eq(llmUsage.tenant_id, context.tenantId));
      const usage = rows.filter(
        (row) => row.flow === "capability_test" && row.model === "fixture-chat",
      );
      expect(usage.length).toBe(3);
      expect(usage.reduce((sum, row) => sum + row.prompt_tokens, 0)).toBeGreaterThanOrEqual(18);
      const headers = {
        authorization: `Bearer ${context.apiKey}`,
        "content-type": "application/json",
      };
      const assignChat = (targets: { connection_id: string; model: string }[]) =>
        fetch(`${context.baseUrl}/v1/settings/ai/roles/chat`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ targets }),
        });
      expect((await assignChat([{ connection_id: id, model: "fixture-chat" }])).status).toBe(200);
      try {
        const chat = await fetch(`${context.baseUrl}/v1/conversations`, {
          method: "POST",
          headers,
          body: JSON.stringify({ title: "Text chat", initial_message: "Say hello." }),
        });
        expect(chat.status).toBe(201);
        const { conversation } = await chat.json();
        const messages = await context.db
          .select()
          .from(conversationMessages)
          .where(eq(conversationMessages.conversation_id, conversation.id));
        expect(messages).toContainEqual(
          expect.objectContaining({
            role: "assistant",
            model: "fixture-chat",
            content: expect.objectContaining({ text: "OK" }),
          }),
        );
        expect(generated.filter((call) => call === "streaming")).toHaveLength(2);
        expect(generated.filter((call) => call === "tools")).toHaveLength(1);
      } finally {
        await assignChat([]);
      }
      generated.length = 0;
      const local = await context.request("POST", "", {
        kind: "ollama",
        name: "Loaded context",
        base_url: provider.url.origin,
        api_key: canary,
      });
      expect(local.status).toBe(201);
      const localId = (await local.json()).id;
      const runLocal = (run: boolean) =>
        context.request("POST", `/${localId}/test`, {
          model: "fixture-chat",
          run,
          allow_unknown_cost: true,
        });
      expect(await (await runLocal(false)).json()).toMatchObject({
        context_tokens: null,
        model_max_context_tokens: 32768,
      });
      expect(generated).toEqual([]);
      const loaded = await (await runLocal(true)).json();
      expect(loaded).toMatchObject({
        context_tokens: 4096,
        model_max_context_tokens: 32768,
        results: { streaming: true },
      });
      expect(generated).toEqual(["streaming", "tools", "strict_json"]);
      const list = await (await context.request("GET")).json();
      expect(list.items).toContainEqual(
        expect.objectContaining({ id: localId, last_test_result: loaded }),
      );
    } finally {
      await provider.stop(true);
    }
  });
  test("tests Anthropic Messages, preserves an inconclusive stream and clears stale results", async () => {
    const seen: string[] = [];
    const provider = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (req.headers.get("authorization") || req.headers.get("x-api-key") !== canary)
          return new Response(null, { status: 401 });
        if (url.pathname === "/v1/models")
          return Response.json({ data: [{ id: "claude-sonnet-4-6" }] });
        if (url.pathname !== "/v1/messages") return new Response(null, { status: 404 });
        const body = await req.json();
        if (body.stream) {
          seen.push("stream");
          return new Response(null, { status: 503 });
        }
        const tool =
          Array.isArray(body.tools) && body.tools.some((t: { name: string }) => t.name === "ping");
        seen.push(tool ? "tools" : "json");
        if (!tool && !body.output_config?.format && !body.output_format)
          return new Response(null, { status: 400 });
        return Response.json({
          id: "fixture",
          type: "message",
          role: "assistant",
          model: body.model,
          stop_reason: tool ? "tool_use" : "end_turn",
          stop_sequence: null,
          content: tool
            ? [{ type: "tool_use", id: "test", name: "ping", input: {} }]
            : [{ type: "text", text: '{"ok":true}' }],
          usage: { input_tokens: 11, output_tokens: 4 },
        });
      },
    });
    try {
      const response = await context.request("POST", "", {
        name: "Messages fixture",
        kind: "anthropic_compatible",
        api_key: canary,
        base_url: new URL("/v1", provider.url).href,
      });
      const { id } = (await response.json()) as { id: string };
      const test = await context.request("POST", `/${id}/test`, {
        model: "claude-sonnet-4-6",
        run: true,
        allow_unknown_cost: true,
      });
      expect(test.status).toBe(200);
      const report = await test.json();
      expect(report).toMatchObject({
        results: { streaming: null, tools: true, strict_json: true },
        suggested_roles: ["judge"],
      });
      expect(seen).toEqual(["stream", "tools", "json"]);
      const renamed = await context.request("PATCH", `/${id}`, {
        name: "Renamed messages fixture",
      });
      expect(await renamed.json()).toMatchObject({ last_test_result: report });
      const changed = await context.request("PATCH", `/${id}`, { api_key: null });
      expect(await changed.json()).toMatchObject({ last_test_at: null, last_test_result: null });
    } finally {
      await provider.stop(true);
    }
  });

  test("a hosted workspace can save its own key but cannot register a loopback endpoint", async () => {
    const previous = getConfig();
    const hosted = await createAiSettingsTestServer("hosted-ai-connections", { hosted: true });
    const config = structuredClone(getConfig());
    config.auth.hosted.enabled = true;
    config.server.hosted_rate_limit = {
      ...config.server.hosted_rate_limit,
      peer_per_minute: 100,
      global_per_minute: 100,
      principal_per_minute: 100,
      tenant_per_minute: 100,
      tenant_per_month: 1000,
    };
    installRuntimeConfig(config);
    const save = (body: unknown) => hosted.request("POST", "", body);
    let onRetry!: () => void;
    const firstRetry = new Promise<void>((resolve) => {
      onRetry = resolve;
    });
    const unsubscribe = logRing.subscribe((entry) => {
      if (entry.action === "retry_transient" && entry.fields.label === "create_ai_connection")
        onRetry();
    });
    try {
      const input = { name: "Workspace provider", kind: "openai", api_key: canary };
      const { saving } = await hosted.db.transaction(async (holder) => {
        await holder.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${hosted.tenantId}::text,741937))`,
        );
        const saving = save(input);
        expect(
          await Promise.race([firstRetry.then(() => "retried"), saving.then(() => "finished")]),
        ).toBe("retried");
        return { saving };
      });
      const created = await saving;
      const createdBody = (await created.json()) as { code?: unknown };
      expect({
        status: created.status,
        error_code: typeof createdBody.code === "string" ? createdBody.code : undefined,
      }).toEqual({ status: 201, error_code: undefined });
      expect(createdBody).toMatchObject({ name: input.name, has_key: true });
      const refused = await save({
        ...input,
        kind: "ollama",
        base_url: "http://localhost:11434",
      });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code: "ai_connection_url_refused" });
      const privateEndpoint = await save({
        ...input,
        kind: "openai_compatible",
        base_url: "https://10.0.0.2/v1",
      });
      expect(privateEndpoint.status).toBe(422);
    } finally {
      unsubscribe();
      await hosted.cleanup();
      installRuntimeConfig(previous);
    }
  });
});
