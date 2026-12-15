import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, asc, eq, sql } from "drizzle-orm";
import { AuditAction } from "../../../audit/types.ts";
import { auditLog, connectors } from "../../../db/schema/index.ts";
import { EngineClient } from "../../../engine-client/index.ts";
import { createDeterministicUuidFactory } from "../../../test-helpers/determinism/ids.ts";
import { withSelfHostedDriverFetchForTests } from "../../../test-helpers/driver-fetch.ts";
import { type ConversationTestCtx, createConversationTestCtx } from "../../tests/setup.ts";
import { callConnectorTool } from "../call-connector.ts";
import type { ToolContext } from "../index.ts";

const nextUuid = createDeterministicUuidFactory(7);
const BASE = "https://api.retry.example";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("call_connector_read_retry");
}, 60_000);

afterAll(async () => {
  await ctx.cleanup();
}, 30_000);

type Scripted = { status: number; headers?: Record<string, string>; body?: unknown };

function upstream(...replies: Scripted[]) {
  const seen: Array<{ method: string; url: string }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    seen.push({
      method: (init?.method ?? request?.method ?? "GET").toUpperCase(),
      url: request ? request.url : String(input),
    });
    const reply = replies[Math.min(seen.length - 1, replies.length - 1)] ?? { status: 200 };
    return new Response(JSON.stringify(reply.body ?? { ok: reply.status < 400 }), {
      status: reply.status,
      headers: { "content-type": "application/json", ...(reply.headers ?? {}) },
    });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

async function seed(slug: string, driver: "http" | "graphql" = "http"): Promise<string> {
  const [row] = await ctx.testDb.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenant_id,
      slug,
      display_name: slug,
      driver,
      environment: "dev",
      auth_type: "none",
      base_url: driver === "graphql" ? `${BASE}/graphql` : BASE,
      config: {},
    })
    .returning();
  if (!row) throw new Error("seed failed");
  return row.id;
}

function toolContext(signal?: AbortSignal): ToolContext {
  return {
    db: ctx.testDb.db,
    tenant_id: ctx.tenant_id,
    conversation_id: nextUuid(),
    actor_id: ctx.user_id,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({
      tenant_id: ctx.tenant_id,
      actor_id: ctx.user_id,
      actor_type: "user",
      db: ctx.testDb.db,
    }),
    getDraft: () => ({ workflow: { name: "", steps: [] } }),
    setDraft: async () => {},
    ...(signal ? { abortSignal: signal } : {}),
  };
}

async function invocations(connectorId: string) {
  const rows = await ctx.testDb.db
    .select({ result: auditLog.result, metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, ctx.tenant_id),
        eq(auditLog.action, AuditAction.CONNECTOR_INVOKED),
        eq(auditLog.resource_id, connectorId),
      ),
    )
    .orderBy(asc(auditLog.ts), asc(sql`ctid`));
  return rows.map((row) => ({
    result: row.result,
    status: (row.metadata as { status_code?: number }).status_code,
  }));
}

type CallData = { status: number; retried?: { first_status: number; waited_ms: number } };

describe("call_connector retries a refused read once", () => {
  test("a GET refused with 429 is sent once more and succeeds", async () => {
    const id = await seed("retry-get-429");
    const api = upstream({ status: 429, headers: { "retry-after": "0" } }, { status: 200 });
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, method: "GET", path: "/items" }),
    );
    expect(result.ok).toBe(true);
    const data = result.data as CallData;
    expect(data.status).toBe(200);
    expect(data.retried).toEqual({ first_status: 429, waited_ms: 0 });
    expect(api.seen.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(await invocations(id)).toEqual([
      { result: "error", status: 429 },
      { result: "success", status: 200 },
    ]);
  });

  test("a GET refused with 503 is sent once more", async () => {
    const id = await seed("retry-get-503");
    const api = upstream({ status: 503, headers: { "retry-after": "0" } }, { status: 200 });
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, path: "/items" }),
    );
    expect((result.data as CallData).status).toBe(200);
    expect(api.seen.length).toBe(2);
  });

  test("a second refusal is returned and not retried again", async () => {
    const id = await seed("retry-twice");
    const api = upstream(
      { status: 429, headers: { "retry-after": "0" } },
      { status: 429, headers: { "retry-after": "0" } },
      { status: 200 },
    );
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, method: "GET", path: "/items" }),
    );
    const data = result.data as CallData;
    expect(data.status).toBe(429);
    expect(data.retried?.first_status).toBe(429);
    expect(api.seen.length).toBe(2);
    expect((await invocations(id)).map((row) => row.status)).toEqual([429, 429]);
  });

  test("a HEAD is a read too", async () => {
    const id = await seed("retry-head");
    const api = upstream({ status: 503, headers: { "retry-after": "0" } }, { status: 200 });
    await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, method: "HEAD", path: "/" }),
    );
    expect(api.seen.map((r) => r.method)).toEqual(["HEAD", "HEAD"]);
  });

  test("a GraphQL query is retried", async () => {
    const id = await seed("retry-graphql-query", "graphql");
    const api = upstream(
      { status: 429, headers: { "retry-after": "0" } },
      { status: 200, body: { data: { viewer: { id: "1" } } } },
    );
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), {
        connector_id: id,
        method: "POST",
        body: { query: "query { viewer { id } }" },
      }),
    );
    expect((result.data as CallData).status).toBe(200);
    expect(api.seen.length).toBe(2);
  });
});

describe("call_connector never repeats what may change something", () => {
  test.each(["POST", "PUT", "PATCH", "DELETE"] as const)("%s is sent once", async (method) => {
    const id = await seed(`retry-write-${method.toLowerCase()}`);
    const api = upstream({ status: 429, headers: { "retry-after": "0" } }, { status: 200 });
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), {
        connector_id: id,
        method,
        path: "/items",
        ...(method === "DELETE" ? {} : { body: { name: "x" } }),
      }),
    );
    expect(api.seen.length).toBe(1);
    const data = result.data as CallData;
    expect(data.status).toBe(429);
    expect(data.retried).toBeUndefined();
    expect((await invocations(id)).length).toBe(1);
  });

  test("a GraphQL mutation is sent once", async () => {
    const id = await seed("retry-graphql-mutation", "graphql");
    const api = upstream({ status: 503, headers: { "retry-after": "0" } }, { status: 200 });
    await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), {
        connector_id: id,
        method: "POST",
        body: { query: "mutation { archive(id: 1) { ok } }" },
      }),
    );
    expect(api.seen.length).toBe(1);
  });
});

describe("call_connector returns the refusal when a retry would not help", () => {
  test.each([400, 401, 403, 404, 500, 502, 504])("status %p is not retried", async (status) => {
    const id = await seed(`retry-status-${status}`);
    const api = upstream({ status }, { status: 200 });
    await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, method: "GET", path: "/x" }),
    );
    expect(api.seen.length).toBe(1);
  });

  test("a Retry-After beyond the chat wait is returned at once", async () => {
    const id = await seed("retry-long-wait");
    const api = upstream({ status: 429, headers: { "retry-after": "120" } }, { status: 200 });
    const result = await withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(), { connector_id: id, method: "GET", path: "/x" }),
    );
    expect(api.seen.length).toBe(1);
    const data = result.data as CallData;
    expect(data.status).toBe(429);
    expect(data.retried).toBeUndefined();
  });

  test("an aborted turn sends no retry", async () => {
    const id = await seed("retry-aborted");
    const controller = new AbortController();
    const api = upstream({ status: 503, headers: { "retry-after": "1" } }, { status: 200 });
    const pending = withSelfHostedDriverFetchForTests(api.fetchImpl, () =>
      callConnectorTool.execute(toolContext(controller.signal), {
        connector_id: id,
        method: "GET",
        path: "/x",
      }),
    );
    await Bun.sleep(100);
    controller.abort();
    await pending;
    expect(api.seen.length).toBe(1);
  });
});
