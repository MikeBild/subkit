import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { IncomingMessage, ServerResponse } from "node:http";
import { and, eq } from "drizzle-orm";
import { auditLog, connectors, executionSteps } from "../../db/schema/index.ts";
import { runExecution } from "../engine.ts";
import { withRateLimitClockForTests } from "../steps/request/rate-limit.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  jsonResponse,
  type MockServer,
} from "./setup.ts";

type Reply = (req: IncomingMessage, res: ServerResponse) => void;

const CLOCK_MS = 1_800_000_000_000;

let ctx: EngineTestCtx;
let mock: MockServer;
let connectorId: string;
let requests: Array<{ method: string; path: string }> = [];
let replies: Record<string, Reply> = {};

const ok: Reply = (_, res) => jsonResponse(res, 200, { ok: true });

function answer(status: number, headers: Record<string, string> = {}, body: unknown = {}): Reply {
  return (_, res) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    jsonResponse(res, status, body);
  };
}

beforeAll(async () => {
  ctx = await createEngineCtx("refused-write-once");
  mock = await createMockServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://mock").pathname;
    requests.push({ method: req.method ?? "GET", path });
    (replies[`${req.method} ${path}`] ?? ok)(req, res);
  });
  const [connector] = await ctx.testDb.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenantId,
      slug: "orders-api",
      display_name: "Orders API",
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url: mock.baseUrl,
      config: {},
    })
    .returning();
  connectorId = connector!.id;
});

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
});

beforeEach(() => {
  requests = [];
  replies = {};
});

const sent = (method: string, path: string) =>
  requests.filter((entry) => entry.method === method && entry.path === path).length;

async function run(steps: unknown[]) {
  const { workflow_id } = await createWorkflowRow(ctx, { name: "refused-write", steps });
  const waits: number[] = [];
  const result = await withRateLimitClockForTests(
    {
      now: () => CLOCK_MS,
      sleep: async (ms) => {
        waits.push(ms);
      },
    },
    () =>
      runExecution({
        db: ctx.testDb.db,
        tenant_id: ctx.tenantId,
        source: { kind: "saved", workflow_id },
        input: null,
      }),
  );
  return { result, waits, step: (key: string) => result.steps.find((s) => s.step_key === key) };
}

const order = (extra: Record<string, unknown> = {}) => ({
  kind: "request",
  id: "order",
  method: "POST",
  url: `${mock.baseUrl}/orders`,
  body: { sku: "A-1" },
  retry_backoff_ms: 50,
  ...extra,
});

describe("a write the provider refuses is sent once", () => {
  test("429 to a POST: one request, upstream_rate_limited, not repeated", async () => {
    replies["POST /orders"] = answer(429, { "retry-after": "1" }, { error: "slow down" });
    const { result, step } = await run([order()]);
    expect(sent("POST", "/orders")).toBe(1);
    expect(result.status).toBe("failed");
    const error = (step("order")?.error ?? {}) as {
      code: string;
      message: string;
      details: unknown;
    };
    expect(error.code).toBe("upstream_rate_limited");
    expect(error.message).toContain("not repeated");
    expect(error.details).toEqual({ retried: false, retry_skipped: "write_not_repeated" });
    expect(step("order")?.retry_count).toBe(0);
  });

  test("rate-limit 403 to a POST: one request, upstream_rate_limited", async () => {
    replies["POST /orders"] = answer(403, { "x-ratelimit-remaining": "0", "retry-after": "1" });
    const { step } = await run([order()]);
    expect(sent("POST", "/orders")).toBe(1);
    expect(((step("order")?.error ?? {}) as { code: string }).code).toBe("upstream_rate_limited");
  });

  test("an auth 403 to a POST stays an http_4xx", async () => {
    replies["POST /orders"] = answer(403, {}, { message: "Forbidden" });
    const { step } = await run([order()]);
    expect(sent("POST", "/orders")).toBe(1);
    expect(((step("order")?.error ?? {}) as { code: string }).code).toBe("http_4xx");
  });

  for (const status of [500, 502, 503]) {
    test(`${status} to a POST: one request, http_5xx, not repeated`, async () => {
      replies["POST /orders"] = answer(status, { "retry-after": "1" });
      const { step } = await run([order()]);
      expect(sent("POST", "/orders")).toBe(1);
      const error = (step("order")?.error ?? {}) as { code: string; message: string };
      expect(error.code).toBe("http_5xx");
      expect(error.message).toContain("not repeated");
    });
  }
});

describe("a write whose connection closes without a response is sent once", () => {
  const hangUp: Reply = (req) => {
    req.resume();
    req.on("end", () => req.socket.destroy());
  };

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    test(`${method}: one request, connection, outcome unclear`, async () => {
      replies[`${method} /orders`] = hangUp;
      const { result, step } = await run([order({ method })]);
      expect(sent(method, "/orders")).toBe(1);
      expect(result.status).toBe("failed");
      expect(step("order")?.retry_count).toBe(0);
      expect(step("order")?.error).toMatchObject({
        code: "connection",
        message: expect.stringContaining("may have reached the target"),
        details: { retried: false, retry_skipped: "write_not_repeated" },
      });
    });
  }

  test("a write on a kept-alive connection is sent once", async () => {
    replies["POST /orders"] = hangUp;
    const { step } = await run([
      { kind: "request", id: "warm", method: "GET", url: `${mock.baseUrl}/orders` },
      order(),
    ]);
    expect(step("warm")?.status).toBe("succeeded");
    expect(sent("POST", "/orders")).toBe(1);
  });

  test("a GET keeps its retries", async () => {
    let calls = 0;
    replies["GET /orders"] = (req, res) => {
      calls += 1;
      (calls < 3 ? hangUp : ok)(req, res);
    };
    const { result } = await run([
      {
        kind: "request",
        id: "list",
        method: "GET",
        url: `${mock.baseUrl}/orders`,
        retry_backoff_ms: 50,
      },
    ]);
    expect(result.status).toBe("succeeded");
    expect(calls).toBeGreaterThanOrEqual(3);
  });
});

describe("retry_on_status applies to reads only", () => {
  test("a POST that lists 503 in retry_on_status is still sent once", async () => {
    replies["POST /orders"] = answer(503);
    const { step } = await run([order({ retry_on_status: [503] })]);
    expect(sent("POST", "/orders")).toBe(1);
    expect(((step("order")?.error ?? {}) as { code: string }).code).toBe("http_5xx");
  });

  test("a POST that lists 409 in retry_on_status is sent once", async () => {
    replies["POST /orders"] = answer(409);
    const { step } = await run([order({ retry_on_status: [409] })]);
    expect(sent("POST", "/orders")).toBe(1);
    expect(((step("order")?.error ?? {}) as { code: string }).code).toBe("http_4xx");
  });

  test("a GET that lists 409 in retry_on_status keeps retrying", async () => {
    let calls = 0;
    replies["GET /orders"] = (req, res) => {
      calls += 1;
      (calls < 3 ? answer(409) : ok)(req, res);
    };
    const { result } = await run([
      {
        kind: "request",
        id: "list",
        method: "GET",
        url: `${mock.baseUrl}/orders`,
        retry_backoff_ms: 50,
        retry_on_status: [409],
      },
    ]);
    expect(result.status).toBe("succeeded");
    expect(sent("GET", "/orders")).toBe(3);
  });
});

describe("a refused read waits and tries again", () => {
  const listStep = () => ({
    kind: "request",
    id: "list",
    method: "GET",
    url: `${mock.baseUrl}/orders`,
    retry_backoff_ms: 50,
  });

  for (const status of [429, 503]) {
    test(`${status} with Retry-After: waits the Retry-After time plus up to 20 % and succeeds`, async () => {
      let calls = 0;
      replies["GET /orders"] = (req, res) => {
        calls += 1;
        (calls === 1 ? answer(status, { "retry-after": "2" }) : ok)(req, res);
      };
      const { result, waits } = await run([listStep()]);
      expect(result.status).toBe("succeeded");
      expect(sent("GET", "/orders")).toBe(2);
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeGreaterThanOrEqual(2000);
      expect(waits[0]).toBeLessThanOrEqual(2400);
    });
  }
});

describe("after a write in the same run, reads are not retried", () => {
  const steps = () => [
    order(),
    {
      kind: "request",
      id: "list",
      method: "GET",
      url: `${mock.baseUrl}/orders`,
      retry_backoff_ms: 50,
    },
  ];

  for (const status of [429, 503]) {
    test(`a read answered ${status} after a completed write is sent once`, async () => {
      replies["GET /orders"] = answer(status, { "retry-after": "1" });
      const { step } = await run(steps());
      expect(sent("POST", "/orders")).toBe(1);
      expect(sent("GET", "/orders")).toBe(1);
      const error = (step("list")?.error ?? {}) as { details: unknown; message: string };
      expect(error.details).toEqual({ retried: false, retry_skipped: "run_already_wrote" });
      expect(error.message).toContain("earlier step in this run already wrote");
    });
  }

  test("a read after a write the provider refused with 429 keeps its retries", async () => {
    replies["POST /orders"] = answer(429, { "retry-after": "1" });
    let calls = 0;
    replies["GET /orders"] = (req, res) => {
      calls += 1;
      (calls === 1 ? answer(429, { "retry-after": "1" }) : ok)(req, res);
    };
    const { step } = await run([
      { ...order(), on_error: "continue" },
      {
        kind: "request",
        id: "list",
        method: "GET",
        url: `${mock.baseUrl}/orders`,
        retry_backoff_ms: 50,
      },
    ]);
    expect(step("order")?.status).toBe("failed");
    expect(step("list")?.status).toBe("succeeded");
    expect(sent("GET", "/orders")).toBe(2);
  });
});

describe("run view and audit name the reason and that no retry was made", () => {
  test("the step row and the connector audit entry carry the code and retried: false", async () => {
    replies["POST /orders"] = answer(429, { "retry-after": "1" });
    const { result } = await run([
      {
        kind: "request",
        id: "order",
        method: "POST",
        connector_id: connectorId,
        path: "/orders",
        body: { sku: "A-1" },
      },
    ]);
    expect(sent("POST", "/orders")).toBe(1);
    const [row] = await ctx.testDb.db
      .select({ error: executionSteps.error, retry_count: executionSteps.retry_count })
      .from(executionSteps)
      .where(
        and(
          eq(executionSteps.execution_id, result.execution_id),
          eq(executionSteps.step_key, "order"),
        ),
      );
    expect(row?.retry_count).toBe(0);
    expect(row?.error).toMatchObject({
      code: "upstream_rate_limited",
      details: { retried: false, retry_skipped: "write_not_repeated" },
    });
    const audits = await ctx.testDb.db
      .select({ result: auditLog.result, metadata: auditLog.metadata })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, ctx.tenantId), eq(auditLog.action, "connector.invoked")));
    const entry = audits.find(
      (a) => (a.metadata as { execution_id?: string }).execution_id === result.execution_id,
    );
    expect(entry?.result).toBe("error");
    expect(entry?.metadata).toMatchObject({
      error_code: "upstream_rate_limited",
      retried: false,
      retry_skipped: "write_not_repeated",
    });
  });
});
