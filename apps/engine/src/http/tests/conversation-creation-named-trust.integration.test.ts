import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { getConfig, installRuntimeConfig } from "../../config/index.ts";
import { setConfigKey } from "../../config/loader.ts";
import { modelUnchecked } from "../../conversations/model-trust.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { connectors, conversationElicitations, llmUsage, users } from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { cannedOpenMeteoBerlinPlan, resetMockProvider } from "../../llm/mock-provider.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { stubProviderHttp } from "../../test-helpers/provider-http.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import {
  browserSessionHeaders,
  createHttpTestServer,
  createSecondaryTenant,
  type HttpTestServer,
} from "./setup.ts";

const ASK = "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.";
const COMPATIBLE_MODEL = "local-author";
const GEMINI_MODEL = "gemini-4-carbon";
const FORECAST = {
  daily: {
    time: ["2026-12-07", "2026-12-08"],
    temperature_2m_max: [6.2, 5.1],
    temperature_2m_min: [0.4, -1.2],
    precipitation_sum: [3.6, 0.2],
  },
};

type Step = { text: string } | { tool: string; args: unknown };
type Default = "checked" | "unchecked";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
let weather: Server;
let weatherBase = "";
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  resetMockProvider();
  weather = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(FORECAST));
  });
  await new Promise<void>((resolve) => weather.listen(0, "127.0.0.1", () => resolve()));
  weatherBase = `http://127.0.0.1:${(weather.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-creation-named-trust");
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  if (weather) await new Promise<void>((resolve) => weather.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

function eventStream(frames: unknown[], done = ""): Response {
  return new Response(
    `${frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("")}${done}`,
    { headers: { "content-type": "text/event-stream" } },
  );
}

function compatibleAnswer(step: Step, call: number): Response {
  const base = {
    id: `chatcmpl-${call}`,
    object: "chat.completion.chunk",
    created: 1,
    model: COMPATIBLE_MODEL,
  };
  const delta =
    "tool" in step
      ? {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: `call_${call}`,
              type: "function",
              function: { name: step.tool, arguments: JSON.stringify(step.args) },
            },
          ],
        }
      : { role: "assistant", content: step.text };
  return eventStream(
    [
      { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
      {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "tool" in step ? "tool_calls" : "stop" }],
      },
      {
        ...base,
        choices: [],
        usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      },
    ],
    "data: [DONE]\n\n",
  );
}

function geminiAnswer(step: Step): Response {
  const part =
    "tool" in step ? { functionCall: { name: step.tool, args: step.args } } : { text: step.text };
  return eventStream([
    {
      candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20 },
      modelVersion: GEMINI_MODEL,
    },
  ]);
}

function cardsIn(value: unknown): Array<Record<string, unknown>> {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(cardsIn);
  const row = value as Record<string, unknown>;
  const intent = row.commit_intent as { kind?: unknown } | undefined;
  return [
    ...(intent?.kind === "save_workflow_draft" ? [row] : []),
    ...Object.values(row).flatMap(cardsIn),
  ];
}

async function createThroughNamedConnection(kind: "openai_compatible" | "gemini", base: Default) {
  const workspace = await createSecondaryTenant(srv, `named-trust-${kind.replaceAll("_", "-")}`);
  const tenant_id = workspace.tenantId;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id,
      email: `${kind}@named-trust.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id, user_id: user.id },
    { ask_before_writing: false },
  );
  const plan = cannedOpenMeteoBerlinPlan(weatherBase) as Step[];
  let streamed = 0;
  const nextStep = async (): Promise<Step> => {
    const step = plan[streamed++] ?? { text: "Done." };
    if (!JSON.stringify(step).includes("$saved_connector_id")) return step;
    const [connector] = await srv.db
      .select({ id: connectors.id })
      .from(connectors)
      .where(and(eq(connectors.tenant_id, tenant_id), isNull(connectors.deleted_at)))
      .orderBy(desc(connectors.created_at))
      .limit(1);
    return JSON.parse(
      JSON.stringify(step).replaceAll("$saved_connector_id", connector?.id ?? "missing"),
    ) as Step;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { stream?: boolean };
      if (!body.stream) return new Response("unsupported", { status: 400 });
      const step = await nextStep();
      return compatibleAnswer(step, streamed);
    },
  });
  const provider = stubProviderHttp(async (call) => {
    if (!new URL(call.url).pathname.endsWith(":streamGenerateContent"))
      return new Response("unsupported", { status: 400 });
    return geminiAnswer(await nextStep());
  });
  const previous = getConfig();
  try {
    const actor = { tenant_id, actor_type: "user" as const, actor_id: user.id };
    const connection = await createAiConnection(srv.db, actor, {
      name: "Author",
      kind,
      api_key: "fixture-author-key",
      ...(kind === "openai_compatible" ? { base_url: new URL("/v1", server.url).href } : {}),
    });
    if (!connection) throw new Error("connection fixture missing");
    const model = kind === "gemini" ? GEMINI_MODEL : COMPATIBLE_MODEL;
    expect(
      await replaceAiRoleRoute(srv.db, actor, "chat", [{ connection_id: connection.id, model }]),
    ).toBe("saved");
    const config = structuredClone(previous);
    config.llm.provider = base === "checked" ? "anthropic" : "openai";
    config.llm.providers.openai.base_url = new URL("/v1", server.url).href;
    if (kind === "openai_compatible")
      config.tenants[tenant_id] = {
        llm: { connection_policy: { allowlist: [{ url: new URL("/v1/*", server.url).href }] } },
      };
    installRuntimeConfig(config);
    await setConfigKey("deployment.mode", "local_workspace", { force: true });
    expect(modelUnchecked(tenant_id)).toBe(base === "unchecked");

    const { conversation } = await createConversation({ tenant_id, actor_id: user.id }, srv.db);
    const headers = {
      ...(await browserSessionHeaders({ db: srv.db, tenantId: tenant_id }, user.id)),
      "x-subkit-client": "cockpit",
    };
    const response = await app.request(`/v1/conversations/${conversation.id}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ message: ASK }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const open = await srv.db
      .select({ input: conversationElicitations.input })
      .from(conversationElicitations)
      .where(
        and(
          eq(conversationElicitations.tenant_id, tenant_id),
          eq(conversationElicitations.conversation_id, conversation.id),
          eq(conversationElicitations.status, "pending"),
        ),
      );
    const reloaded = await app.request(`/v1/conversations/${conversation.id}`, { headers });
    expect(reloaded.status).toBe(200);
    const usage = await srv.db
      .select({ connection_id: llmUsage.connection_id, model: llmUsage.model })
      .from(llmUsage)
      .where(and(eq(llmUsage.tenant_id, tenant_id), eq(llmUsage.flow, "converse")));
    return {
      open,
      reloaded: cardsIn(await reloaded.json()),
      usage,
      connection_id: connection.id,
      model,
    };
  } finally {
    await setConfigKey("deployment.mode", "server", { force: true });
    installRuntimeConfig(previous);
    provider.restore();
    server.stop(true);
  }
}

describe("the final card names the connection that authored the workflow", () => {
  test("an unchecked named connection keeps its note beside a checked default", async () => {
    const created = await createThroughNamedConnection("openai_compatible", "checked");
    expect(created.open).toHaveLength(1);
    expect(created.open[0]?.input).toMatchObject({
      commit_intent: { kind: "save_workflow_draft" },
      model_trust: "unchecked",
    });
    expect(created.reloaded.length).toBeGreaterThan(0);
    for (const card of created.reloaded) expect(card).toMatchObject({ model_trust: "unchecked" });
    expect(created.usage.length).toBeGreaterThan(0);
    for (const row of created.usage)
      expect(row).toEqual({ connection_id: created.connection_id, model: created.model });
  }, 180_000);

  test("a checked named connection gets no note from an unchecked default", async () => {
    const created = await createThroughNamedConnection("gemini", "unchecked");
    expect(created.open).toHaveLength(1);
    expect(created.open[0]?.input).toMatchObject({
      commit_intent: { kind: "save_workflow_draft" },
    });
    expect(created.open[0]?.input).not.toHaveProperty("model_trust");
    expect(created.reloaded.length).toBeGreaterThan(0);
    for (const card of created.reloaded) expect(card).not.toHaveProperty("model_trust");
    expect(created.usage.length).toBeGreaterThan(0);
    for (const row of created.usage)
      expect(row).toEqual({ connection_id: created.connection_id, model: created.model });
  }, 180_000);
});
