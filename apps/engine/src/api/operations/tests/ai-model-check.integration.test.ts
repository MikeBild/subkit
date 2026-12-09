import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog } from "../../../db/schema/index.ts";
import {
  clearAiSetupCache,
  resolveModelRoute,
  setSelectionCheckTimingForTests,
  settleSelectionChecksForTests,
} from "../../../llm/index.ts";
import { createDeterministicUuidFactory } from "../../../test-helpers/determinism/ids.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

const KEY = "model-check-recorded-key-0123456789";
const BIG = "acme-70b";
const SMALL = "acme-8b";
const nextUuid = createDeterministicUuidFactory(0xa1c);

type Behavior = "answer" | "key" | "quota" | "rate" | "missing" | "refused" | "slow";

const SCENARIOS: Record<string, { models: string[]; big: Behavior; small: Behavior }> = {
  key: { models: [BIG, SMALL], big: "key", small: "key" },
  quota: { models: [BIG, SMALL], big: "quota", small: "quota" },
  rate: { models: [BIG, SMALL], big: "rate", small: "answer" },
  missing: { models: [BIG, SMALL], big: "missing", small: "answer" },
  refused: { models: [BIG, SMALL], big: "refused", small: "refused" },
  only: { models: [BIG], big: "missing", small: "answer" },
  slow: { models: [BIG, SMALL], big: "slow", small: "answer" },
  late: { models: [BIG, SMALL], big: "slow", small: "answer" },
  good: { models: [BIG, SMALL], big: "answer", small: "answer" },
};

const chunk = (model: string) =>
  `data: ${JSON.stringify({
    id: "part",
    object: "chat.completion.chunk",
    created: 1,
    model,
    choices: [{ index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null }],
  })}\n\ndata: [DONE]\n\n`;

function reply(behavior: Behavior, model: string): Response | Promise<Response> {
  switch (behavior) {
    case "answer":
      return new Response(chunk(model), { headers: { "content-type": "text/event-stream" } });
    case "key":
      return Response.json(
        {
          error: {
            message: `Incorrect API key provided: ${KEY}.`,
            type: "invalid_request_error",
            code: "invalid_api_key",
          },
        },
        { status: 401 },
      );
    case "quota":
      return Response.json(
        {
          error: {
            message: "You exceeded your current quota, please check your plan and billing details.",
            type: "insufficient_quota",
            code: "insufficient_quota",
          },
        },
        { status: 429 },
      );
    case "rate":
      return Response.json(
        {
          error: {
            message: `Rate limit reached for ${model} on requests per min (RPM): Limit 3, Used 3, Requested 1.`,
            type: "requests",
            code: "rate_limit_exceeded",
          },
        },
        { status: 429 },
      );
    case "missing":
      return Response.json(
        {
          error: {
            message: `The model \`${model}\` does not exist or you do not have access to it.`,
            code: "model_not_found",
          },
        },
        { status: 404 },
      );
    case "refused":
      return Response.json(
        { error: { message: "The server had an error while processing your request." } },
        { status: 500 },
      );
    case "slow":
      return Bun.sleep(400).then(() => reply("key", model));
  }
}

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
let provider: ReturnType<typeof Bun.serve>;
const chatCalls: string[] = [];

beforeAll(async () => {
  context = await createAiSettingsTestServer("ai-model-check");
  provider = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const [, scenarioName, , endpoint] = url.pathname.split("/");
      const scenario = SCENARIOS[scenarioName ?? ""];
      if (!scenario) return new Response(null, { status: 404 });
      if (endpoint === "models")
        return Response.json({ data: scenario.models.map((id) => ({ id })) });
      const body = (await req.json()) as { model: string };
      chatCalls.push(`${scenarioName}:${body.model}`);
      return reply(body.model === BIG ? scenario.big : scenario.small, body.model);
    },
  });
});

afterEach(() => setSelectionCheckTimingForTests(null));

afterAll(async () => {
  await provider?.stop(true);
  await context?.cleanup();
});

function create(scenario: string, body: Record<string, unknown> = {}) {
  return context.request("POST", "", {
    name: `Check ${scenario} ${nextUuid().slice(0, 8)}`,
    kind: "openai_compatible",
    base_url: new URL(`/${scenario}/v1`, provider.url).href,
    api_key: KEY,
    verify_model: BIG,
    ...body,
  });
}

function selection(body: unknown) {
  return fetch(`${context.baseUrl}/v1/settings/ai/selection`, {
    method: "PUT",
    headers: { authorization: `Bearer ${context.apiKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function readCheck() {
  return fetch(`${context.baseUrl}/v1/settings/ai/selection/check`, {
    headers: { authorization: `Bearer ${context.apiKey}` },
  });
}

async function unverified(scenario: string) {
  const created = await create(scenario, { verify_model: undefined });
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

describe("setting up a model connection names why the model did not answer", () => {
  test("a rejected key is named and no other model is tried", async () => {
    chatCalls.length = 0;
    const response = await create("key");
    expect(response.status).toBe(422);
    const body = (await response.json()) as { code: string; details: Record<string, unknown> };
    expect(body.code).toBe("ai_connection_key_rejected");
    expect(body.details.reason).toStartWith("Incorrect API key provided:");
    expect(JSON.stringify(body)).not.toContain(KEY);
    expect(body.details.suggested_model).toBeUndefined();
    expect(chatCalls).toEqual([`key:${BIG}`]);
  });

  test("a quota 429 fails as no credit left, and the smaller model is checked once", async () => {
    chatCalls.length = 0;
    const response = await create("quota");
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "ai_connection_quota_exhausted",
      details: { reason: expect.stringContaining("exceeded your current quota") },
    });
    expect(chatCalls).toEqual([`quota:${BIG}`, `quota:${SMALL}`]);
  });

  test("a transient rate limit passes the check", async () => {
    expect((await create("rate")).status).toBe(201);
  });

  test("an unknown model is named and a smaller model that answered is suggested", async () => {
    const response = await create("missing");
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "ai_connection_model_not_found",
      details: {
        reason: expect.stringContaining("does not exist"),
        suggested_model: SMALL,
      },
    });
  });

  test("no suggestion when the smaller model does not answer either", async () => {
    const response = await create("refused");
    expect(response.status).toBe(422);
    const body = (await response.json()) as { code: string; details: Record<string, unknown> };
    expect(body.code).toBe("ai_connection_model_refused");
    expect(body.details.reason).toContain("server had an error");
    expect(body.details.suggested_model).toBeUndefined();
  });

  test("no suggestion when the connection has only one model", async () => {
    const response = await create("only");
    expect(response.status).toBe(422);
    const body = (await response.json()) as { code: string; details: Record<string, unknown> };
    expect(body.code).toBe("ai_connection_model_not_found");
    expect(body.details.suggested_model).toBeUndefined();
  });

  test("switching to the suggestion saves it and records the switch in the audit log", async () => {
    const response = await create("missing", { verify_model: SMALL, switched_from: BIG });
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    const log = await context.db
      .select({ metadata: auditLog.metadata })
      .from(auditLog)
      .where(eq(auditLog.resource_id, id));
    expect(log.map((entry) => entry.metadata)).toContainEqual(
      expect.objectContaining({ operation: "test", model: SMALL, switched_from: BIG }),
    );
  });
});

describe("changing the chat model checks it first", () => {
  test("a failing model is not saved, the reason and a suggestion come back", async () => {
    const id = await unverified("missing");
    clearAiSetupCache(context.tenantId);
    const before = await resolveModelRoute(context.tenantId, context.db, "converse").catch(
      () => null,
    );
    const response = await selection({ primary: { connection_id: id, model: BIG } });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "ai_connection_model_not_found",
      details: { reason: expect.stringContaining("does not exist"), suggested_model: SMALL },
    });
    const after = await resolveModelRoute(context.tenantId, context.db, "converse").catch(
      () => null,
    );
    expect(after?.primary ?? null).toBe(before?.primary ?? null);
  });

  test("switching to the suggestion saves it and the audit log names the switch", async () => {
    const id = await unverified("missing");
    const response = await selection({
      primary: { connection_id: id, model: SMALL },
      switched_from: BIG,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      selection: { primary: { connection_id: id, model: SMALL } },
      check: { status: "passed", connection_id: id, model: SMALL },
    });
    const log = await context.db
      .select({ metadata: auditLog.metadata })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, context.tenantId), eq(auditLog.resource_id, "chat")));
    expect(log.map((entry) => entry.metadata)).toContainEqual(
      expect.objectContaining({ check: "passed", switched_from: BIG }),
    );
  });

  test("continue anyway saves the failing model without a check", async () => {
    const id = await unverified("refused");
    chatCalls.length = 0;
    const response = await selection({
      primary: { connection_id: id, model: BIG },
      check: "skip",
    });
    expect(response.status).toBe(200);
    expect(chatCalls).toEqual([]);
    expect(await response.json()).toMatchObject({
      selection: { primary: { connection_id: id, model: BIG } },
      check: { status: "none" },
    });
  });

  test("a rate limited model passes and is saved", async () => {
    const id = await unverified("rate");
    const response = await selection({ primary: { connection_id: id, model: BIG } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ check: { status: "passed" } });
  });

  test("after the wait the choice is saved and the check finishes in the background", async () => {
    setSelectionCheckTimingForTests({ waitMs: 50, capMs: 5_000 });
    const id = await unverified("late");
    const response = await selection({ primary: { connection_id: id, model: BIG } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      selection: { primary: { connection_id: id, model: BIG } },
      check: { status: "pending", connection_id: id, model: BIG },
    });
    expect(await (await readCheck()).json()).toMatchObject({ status: "pending", model: BIG });
    await settleSelectionChecksForTests();
    expect(await (await readCheck()).json()).toMatchObject({
      status: "failed",
      connection_id: id,
      model: BIG,
      code: "ai_connection_key_rejected",
      reason: expect.stringContaining("Incorrect API key"),
    });
  });

  test("an unchanged primary is not checked again when only the fallback changes", async () => {
    const id = await unverified("good");
    expect((await selection({ primary: { connection_id: id, model: BIG } })).status).toBe(200);
    chatCalls.length = 0;
    const response = await selection({
      primary: { connection_id: id, model: BIG },
      fallback: { connection_id: id, model: SMALL },
    });
    expect(response.status).toBe(200);
    expect(chatCalls).toEqual([]);
  });
});
