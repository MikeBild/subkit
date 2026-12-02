import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, asc, eq } from "drizzle-orm";
import { getConfig, installRuntimeConfig } from "../../../config/index.ts";
import { conversationMessages, llmConnections, llmUsage } from "../../../db/schema/index.ts";
import { createSecondaryTenant } from "../../../http/tests/setup.ts";
import { resolveModelRoute, runSummarizeFlow } from "../../../llm/index.ts";
import { anthropicAnswer, anthropicStreamAnswer } from "../../../test-helpers/provider-http.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
beforeAll(async () => {
  context = await createAiSettingsTestServer("workspace-ai-role-routes");
});
afterAll(async () => {
  await context?.cleanup();
});

describe("workspace AI role routes", () => {
  test("rejects an existing connection outside the workspace policy before contacting its provider", async () => {
    const ws = await createSecondaryTenant(context, "ai-policy");
    const previous = getConfig();
    const auth = ws.admin.apiKey;
    const created = await context.request(
      "POST",
      "",
      { name: "Policy fixture", kind: "openai", region: "test-eu" },
      auth,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    try {
      const config = structuredClone(previous);
      config.tenants[ws.tenantId] = {
        llm: { connection_policy: { allowlist: [{ region: "test-us" }] } },
      };
      installRuntimeConfig(config);
      const list = await context.request("GET", "", undefined, auth);
      expect(await list.json()).toMatchObject({
        items: [{ id, policy_refusal: expect.any(String) }],
      });
      const models = await context.request("GET", `/${id}/models`, undefined, auth);
      expect(models.status).toBe(409);
      const role = await fetch(`${context.baseUrl}/v1/settings/ai/roles/chat`, {
        method: "PUT",
        headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
        body: JSON.stringify({ targets: [{ connection_id: id, model: "fixture" }] }),
      });
      expect(role.status).toBe(409);
      const check = await context.request("POST", `/${id}/test`, { model: "fixture" }, auth);
      expect(check.status).toBe(409);
    } finally {
      installRuntimeConfig(previous);
    }
  });

  test("first chat reaches the third assigned connection with the same model and its own key", async () => {
    const previous = getConfig();
    const config = structuredClone(previous);
    config.llm.provider = null;
    config.llm.api_key = "";
    const ws = await createSecondaryTenant(context, "chat-assignment");
    const model = "claude-haiku-4-5";
    const text = "Answer from the third named connection.";
    const calls: string[] = [];
    const chargeback: Array<string | null> = [];
    const streamTools: boolean[] = [];
    const summaryCalls: string[] = [];
    let refuseLast = false;
    const upstream = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        const slot = path.split("/")[1];
        if (!path.endsWith("/messages") || req.headers.get("x-api-key") !== `fixture-${slot}`)
          return new Response(null, { status: 401 });
        const body = await req.json();
        if (body.stream) chargeback.push(req.headers.get("x-chargeback"));
        if (body.model !== model) return new Response(null, { status: 400 });
        if (body.stream) streamTools.push(Array.isArray(body.tools) && body.tools.length > 0);
        (body.stream ? calls : summaryCalls).push(slot!);
        if (slot === "three" && refuseLast) return new Response(null, { status: 401 });
        if (slot === "three")
          return body.stream ? anthropicStreamAnswer(model, text) : anthropicAnswer(model);
        const message = slot === "one" ? "insufficient_quota" : "context_length_exceeded";
        return Response.json(
          { type: "error", error: { type: "invalid_request_error", message } },
          { status: 400 },
        );
      },
    });
    try {
      installRuntimeConfig(config);
      const targets: { connection_id: string; model: string }[] = [];
      for (const slot of ["one", "two", "three"]) {
        const created = await context.request(
          "POST",
          "",
          {
            name: slot,
            kind: "anthropic_compatible",
            base_url: new URL(`/${slot}/v1`, upstream.url).href,
            ...(slot === "three" ? { region: "eu-central-1" } : {}),
            api_key: `fixture-${slot}`,
          },
          ws.admin.apiKey,
        );
        expect(created.status).toBe(201);
        targets.push({ connection_id: (await created.json()).id, model });
      }
      const headers = {
        authorization: `Bearer ${ws.admin.apiKey}`,
        "content-type": "application/json",
      };
      const routed = structuredClone(getConfig());
      const overlay = routed.tenants[ws.tenantId];
      routed.tenants[ws.tenantId] = {
        ...overlay,
        llm: {
          ...overlay?.llm,
          cost_center: "support",
          gateway_headers: {
            [targets[2]!.connection_id]: { "x-chargeback": "{workspace}/{cost_center}" },
          },
        },
      };
      installRuntimeConfig(routed);
      const setFirstModelContext = (contextTokens: number) =>
        context.db
          .update(llmConnections)
          .set({
            last_test_result: {
              model,
              checks: ["streaming", "tools"],
              results: { streaming: true, tools: false },
              context_tokens: contextTokens,
              estimated_usd: null,
              max_output_tokens_per_call: 64,
              suggested_roles: ["summarize"],
            },
          })
          .where(
            and(
              eq(llmConnections.tenant_id, ws.tenantId),
              eq(llmConnections.id, targets[0]!.connection_id),
            ),
          );
      await setFirstModelContext(4096);
      const connections = await (
        await context.request("GET", "", undefined, ws.admin.apiKey)
      ).json();
      expect(
        connections.items.find((c: { id: string }) => c.id === targets[0]!.connection_id)
          .last_test_result.suggested_roles,
      ).toEqual(["summarize", "chat"]);
      const saved = await fetch(`${context.baseUrl}/v1/settings/ai/roles/chat`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ targets }),
      });
      expect(saved.status).toBe(200);
      const status = await fetch(`${context.baseUrl}/v1/status`, { headers });
      expect(await status.json()).toMatchObject({
        llm_provider: { detected: "anthropic_compatible", ok: true },
      });
      const bootstrap = await fetch(`${context.baseUrl}/v1/cockpit/bootstrap`, {
        headers: await ws.admin.sessionHeaders(),
      });
      expect(await bootstrap.json()).toMatchObject({
        ai_access: { provider: "anthropic_compatible", model, configured: true, own_key: true },
      });
      const startChat = () =>
        fetch(`${context.baseUrl}/v1/conversations`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            initial_message: "Say hello in one sentence.",
            title: "Assigned chat",
          }),
        });
      const chat = await startChat();
      expect(chat.status).toBe(201);
      const result = await chat.json();
      expect(calls).toEqual(["one", "two", "three"]);
      expect(chargeback).toEqual([null, null, `${ws.tenantId}/support`]);
      expect(streamTools).toEqual([false, true, true]);
      const rows = await context.db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversation_id, result.conversation.id));
      expect(rows.filter((row) => row.role === "assistant")).toContainEqual(
        expect.objectContaining({ model, content: expect.objectContaining({ text }) }),
      );
      expect(
        (
          await fetch(`${context.baseUrl}/v1/settings/ai/roles/summarize`, {
            method: "PUT",
            headers,
            body: JSON.stringify({ targets }),
          })
        ).status,
      ).toBe(200);
      const start = summaryCalls.length;
      const summary = await runSummarizeFlow(
        { tenant_id: ws.tenantId, prompt: "Summarize this test." },
        context.db,
      );
      expect(summary).toMatchObject({ summary: "OK", model_used: model, fell_back: true });
      expect(summaryCalls.slice(start)).toEqual(["one", "two", "three"]);
      const receipts = (flow: string) =>
        context.db
          .select({
            connection_id: llmUsage.connection_id,
            region: llmUsage.region,
            result: llmUsage.result,
          })
          .from(llmUsage)
          .where(and(eq(llmUsage.tenant_id, ws.tenantId), eq(llmUsage.flow, flow)))
          .orderBy(asc(llmUsage.id));
      const expected = targets.map((target, index) => ({
        connection_id: target.connection_id,
        region: index === 2 ? "eu-central-1" : null,
        result: index === 2 ? "success" : "error",
      }));
      expect(await receipts("converse")).toEqual(expected);
      // allow-wall-clock: the stats endpoint groups the request that was just persisted.
      const from = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const spend = await fetch(
        `${context.baseUrl}/v1/stats/llm?bucket=hour&from=${from}&flow=converse&result=success&group_by=flow,model,connection,region&model=${model}`,
        { headers },
      );
      expect(spend.status).toBe(200);
      const report = await spend.json();
      expect(report.groups[0]?.key).toEqual({
        flow: "converse",
        model,
        connection: targets[2]!.connection_id,
        region: "eu-central-1",
      });
      expect(report.cost).toMatchObject({
        amount: 0,
        unpriced_calls: 1,
        unpriced_models: [model],
        rates_basis: "recorded",
      });
      expect(report.groups[0]).not.toHaveProperty("model_price");
      expect(await receipts("summarize")).toEqual(expected);
      await setFirstModelContext(16);
      const shortContext = await startChat();
      expect(shortContext.status).toBe(201);
      expect(calls.slice(3)).toEqual(["two", "three"]);
      expect((await receipts("converse")).slice(3)).toEqual(expected.slice(1));
      const shortSummary = await runSummarizeFlow(
        { tenant_id: ws.tenantId, prompt: "Summarize using the next available model." },
        context.db,
      );
      expect(shortSummary).toMatchObject({ summary: "OK", model_used: model, fell_back: true });
      expect((await receipts("summarize")).slice(3)).toEqual(expected.slice(1));
      refuseLast = true;
      await expect(
        runSummarizeFlow({ tenant_id: ws.tenantId, prompt: "Summarize again." }, context.db),
      ).rejects.toThrow();
      expect((await receipts("summarize")).slice(5)).toEqual(
        expected.slice(1).map((row) => ({
          ...row,
          result: row.result === "success" ? "key_rejected" : "error",
        })),
      );
    } finally {
      installRuntimeConfig(previous);
      await upstream.stop(true);
    }
  }, 30_000);

  test("replaces role targets in order and keeps references within their workspace", async () => {
    const other = await createSecondaryTenant(context, "ai-roles");
    const add = async (name: string, key = context.apiKey) => {
      const res = await context.request("POST", "", { name, kind: "openai" }, key);
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: string }).id;
    };
    const targets: { connection_id: string; model: string }[] = [];
    for (const name of ["Local priority", "Gateway priority", "Direct priority"]) {
      targets.push({ connection_id: await add(name), model: "same-model" });
    }
    const foreign = await add("Other workspace", other.admin.apiKey);
    const roles = `${context.baseUrl}/v1/settings/ai/roles`;
    const set = (values: typeof targets, key = context.apiKey) =>
      fetch(`${roles}/chat`, {
        method: "PUT",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ targets: values }),
      });
    const list = async (key = context.apiKey) =>
      (await fetch(roles, { headers: { authorization: `Bearer ${key}` } })).json();
    expect((await set(targets)).status).toBe(200);
    expect((await set([{ connection_id: foreign, model: "foreign" }])).status).toBe(404);
    expect((await set([], other.member.apiKey)).status).toBe(403);
    expect((await set([...targets, ...targets])).status).toBe(400);
    expect((await set([targets[0]!, targets[0]!])).status).toBe(400);
    expect(await list()).toEqual({
      items: targets.map((t) => ({ ...t, kind: "openai", role: "chat" })),
      pilot: { status: "not_assigned" },
    });
    expect(await list(other.admin.apiKey)).toEqual({ items: [] });
    expect((await context.request("DELETE", `/${targets[0]!.connection_id}`)).status).toBe(409);
    expect((await set([])).status).toBe(200);
    const setBackground = (values: typeof targets) =>
      fetch(`${roles}/background`, {
        method: "PUT",
        headers: { authorization: `Bearer ${context.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ targets: values }),
      });
    expect((await setBackground(targets)).status).toBe(200);
    for (const flow of ["workflow_step", "catalog_describe", "extract"] as const) {
      const route = await resolveModelRoute(context.tenantId, context.db, flow);
      expect(route.targets?.map((t) => t.connection_id)).toEqual(
        targets.map((t) => t.connection_id),
      );
    }
    expect((await setBackground([])).status).toBe(200);
    for (const target of targets)
      expect((await context.request("DELETE", `/${target.connection_id}`)).status).toBe(200);
    expect(
      (await context.request("DELETE", `/${foreign}`, undefined, other.admin.apiKey)).status,
    ).toBe(200);
  });
});
