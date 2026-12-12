import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createSecondaryTenant } from "../../../http/tests/setup.ts";
import { clearAiSetupCache, readAiSetup, resolveModelRoute } from "../../../llm/index.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
let provider: ReturnType<typeof Bun.serve>;
beforeAll(async () => {
  context = await createAiSettingsTestServer("ai-setup");
  provider = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.startsWith("/rejected")) return new Response("no", { status: 401 });
      if (url.pathname.endsWith("/chat/completions"))
        return new Response(
          `data: ${JSON.stringify({
            id: "part",
            object: "chat.completion.chunk",
            created: 1,
            model: "chat-large",
            choices: [
              { index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null },
            ],
          })}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      return Response.json({
        data: [
          { id: "chat-large" },
          { id: "chat-small" },
          { id: "chat-small-2026-01-01" },
          { id: "text-embedding-3-small" },
          { id: "whisper-1" },
        ],
      });
    },
  });
});
afterAll(async () => {
  await provider?.stop(true);
  await context?.cleanup();
});

function setup(key = context.apiKey, method = "GET", path = "setup", body?: unknown) {
  return fetch(`${context.baseUrl}/v1/settings/ai/${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function connection(name: string, prefix: string) {
  const created = await context.request("POST", "", {
    name,
    kind: "openai_compatible",
    base_url: new URL(`/${prefix}`, provider.url).href,
    api_key: "setup-key",
  });
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

describe("AI setup", () => {
  test("starts with connecting a provider", async () => {
    const response = await setup();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      connections: [],
      models: [],
      selection: { primary: null, fallback: null, role_overrides: [] },
      next_step: "connect",
    });
  });

  test("lists chat models of every connection, saves the choice and other work follows it", async () => {
    const good = await connection("Company gateway", "v1");
    const bad = await connection("Old gateway", "rejected");
    const body = (await (await setup()).json()) as {
      connections: { id: string; status: string }[];
      models: { connection_id: string; model: string; name: string; price: unknown }[];
      budget: unknown;
      next_step: string;
    };
    expect(body.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: good, status: "ok" }),
        expect.objectContaining({ id: bad, status: "key_rejected" }),
      ]),
    );
    expect(body.models.map((model) => model.model).sort()).toEqual(["chat-large", "chat-small"]);
    expect(body.models.every((model) => model.connection_id === good && model.price === null)).toBe(
      true,
    );
    expect(body.models.find((model) => model.model === "chat-large")?.name).toBe("Chat Large");
    expect(body.budget).toMatchObject({ currency: "USD" });
    expect(body.next_step).toBe("choose_model");

    const saved = await setup(context.apiKey, "PUT", "selection", {
      primary: { connection_id: good, model: "chat-large" },
      fallback: { connection_id: good, model: "chat-small" },
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      selection: {
        primary: { connection_id: good, model: "chat-large" },
        fallback: { connection_id: good, model: "chat-small" },
      },
      next_step: "ready",
    });
    const background = await resolveModelRoute(context.tenantId, context.db, "workflow_step");
    expect(background.primary).toBe("chat-large");
    expect(background.fallback).toBe("chat-small");

    const same = await setup(context.apiKey, "PUT", "selection", {
      primary: { connection_id: good, model: "chat-large" },
      fallback: { connection_id: good, model: "chat-large" },
    });
    expect(same.status).toBe(400);
  });

  test("keeps workspaces apart", async () => {
    const other = await createSecondaryTenant(context, "ai-setup-other");
    const foreign = (await (await setup()).json()) as { connections: { id: string }[] };
    const own = (await (await setup(other.admin.apiKey)).json()) as { connections: unknown[] };
    expect(own.connections).toEqual([]);
    const id = foreign.connections[0]?.id ?? "";
    const stolen = await setup(other.admin.apiKey, "PUT", "selection", {
      primary: { connection_id: id, model: "chat-large" },
    });
    expect(stolen.status).toBe(404);
    const member = await setup(other.member.apiKey, "PUT", "selection", {
      primary: { connection_id: id, model: "chat-large" },
    });
    expect(member.status).toBe(403);
  });

  test("prices direct provider models from the catalog", async () => {
    const created = await context.request("POST", "", {
      name: "OpenAI",
      kind: "openai",
      api_key: "sk-setup",
    });
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { id: string }).id;
    clearAiSetupCache(context.tenantId);
    const fake = Object.assign(
      async () => Response.json({ data: [{ id: "gpt-4.1-mini" }, { id: "whisper-1" }] }),
      { preconnect: () => {} },
    ) as unknown as typeof fetch;
    const view = await readAiSetup(context.db, context.tenantId, { fetchImpl: fake });
    const priced = view.models.find((model) => model.connection_id === id);
    expect(priced).toMatchObject({ model: "gpt-4.1-mini", name: "GPT-4.1 mini" });
    expect(priced?.price?.currency).toBe("USD");
    expect(priced?.typical_reply_cost).toBeGreaterThan(0);
    expect(view.models.some((model) => model.model === "whisper-1")).toBe(false);
  });

  test("estimates gateway prices from the catalog and names vendor models", async () => {
    const created = await context.request("POST", "", {
      name: "OpenRouter",
      kind: "openai_compatible",
      base_url: "https://openrouter.ai/api/v1",
      api_key: "sk-or-setup",
    });
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { id: string }).id;
    clearAiSetupCache(context.tenantId);
    const fake = Object.assign(
      async () =>
        Response.json({
          data: [{ id: "anthropic/claude-sonnet-5-5" }, { id: "vendor/unknown-1" }],
        }),
      { preconnect: () => {} },
    ) as unknown as typeof fetch;
    const view = await readAiSetup(context.db, context.tenantId, { fetchImpl: fake });
    const gateway = view.models.filter((model) => model.connection_id === id);
    expect(gateway.find((model) => model.model === "anthropic/claude-sonnet-5-5")).toMatchObject({
      name: "Claude Sonnet 5.5",
      price: { input_per_mtok: 2, output_per_mtok: 10, source: "catalog_estimate" },
    });
    expect(gateway.find((model) => model.model === "vendor/unknown-1")?.price).toBeNull();
  });
});
