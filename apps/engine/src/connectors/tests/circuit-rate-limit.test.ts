import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq } from "drizzle-orm";
import { connectors, events, executionSteps, executions, tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { withRateLimitClockForTests } from "../../execution/steps/request/rate-limit.ts";
import { runRequestStep } from "../../execution/steps/request.ts";
import type { StepResult, StepRunContext } from "../../execution/types.ts";
import { RunLlmBudget } from "../../llm/accounting/index.ts";
import { logger } from "../../logging/index.ts";
import {
  createDeterministicClock,
  type DeterministicClock,
  FROZEN_NOW,
  installClock,
  restoreClock,
} from "../../test-helpers/determinism/clock.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import type { NowProvider } from "../../utils/clock.ts";
import type { RequestStep } from "../../workflows/types.ts";
import { createConnector } from "../service.ts";

const BASE_MS = 60_000;

interface Stub {
  url: string;
  hits: () => number;
  reply: (status: number, headers?: Record<string, string>) => void;
  hold: () => () => void;
  close: () => Promise<void>;
}

async function startStub(): Promise<Stub> {
  let count = 0;
  let status = 429;
  let headers: Record<string, string> = {};
  let gate: Promise<void> = Promise.resolve();
  const server: Server = createServer(async (_req, res) => {
    count += 1;
    await gate;
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.end(JSON.stringify(status === 200 ? { ok: true } : { message: "slow down" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => count,
    reply: (s, h = {}) => {
      status = s;
      headers = h;
    },
    hold: () => {
      let release = () => {};
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        release();
        gate = Promise.resolve();
      };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let testDb: TestDb;
let tenantId: string;
let stub: Stub;
let clock: DeterministicClock;
let previousClock: NowProvider | null = null;

beforeAll(async () => {
  testDb = await createTestDb("circuit_rate_limit");
  const [t] = await testDb.db
    .insert(tenants)
    .values({ slug: "circuit-rl", display_name: "circuit tenant" })
    .returning();
  tenantId = t!.id;
  stub = await startStub();
});

afterEach(() => {
  restoreClock(previousClock);
});

afterAll(async () => {
  if (stub) await stub.close();
  if (testDb) await testDb.cleanup();
});

function freshClock(): DeterministicClock {
  clock = createDeterministicClock(FROZEN_NOW);
  previousClock = installClock(clock);
  return clock;
}

async function seedConnector(slug: string): Promise<string> {
  const c = await createConnector(
    {
      tenant_id: tenantId,
      input: {
        name: slug,
        driver: "http",
        environment: "dev",
        auth_type: "none",
        base_url: stub.url,
      },
      actor_id: null,
    },
    testDb.db,
  );
  await testDb.db
    .update(connectors)
    .set({ circuit_reset_ms: BASE_MS })
    .where(eq(connectors.id, c.id));
  return c.id;
}

async function row(id: string) {
  const [r] = await testDb.db.select().from(connectors).where(eq(connectors.id, id));
  return r!;
}

async function call(connectorId: string, method: "GET" | "POST" = "GET"): Promise<StepResult> {
  const step: RequestStep = {
    id: "list",
    kind: "request",
    method,
    connector_id: connectorId,
    path: "/items",
    max_retries: 0,
    timeout_ms: 30_000,
  };
  const [exec] = await testDb.db
    .insert(executions)
    .values({
      tenant_id: tenantId,
      source_kind: "step",
      status: "running",
      request_source: "api",
      execution_mode: "dev",
    })
    .returning({ id: executions.id });
  const [stepRow] = await testDb.db
    .insert(executionSteps)
    .values({
      tenant_id: tenantId,
      execution_id: exec!.id,
      step_key: step.id,
      step_index: 0,
      kind: "request",
      status: "running",
      started_at: new Date(clock.now()),
    })
    .returning({ id: executionSteps.id });
  const ctx: StepRunContext = {
    db: testDb.db,
    tenant_id: tenantId,
    execution_id: exec!.id,
    workflow_id: "",
    workflow_version_id: "",
    request_source: "api",
    parent_execution_id: null,
    depth: 0,
    signal: new AbortController().signal,
    scope: {},
    started_at: new Date(clock.now()),
    workflow_slug: "test",
    trace_id: null,
    principal: null,
    execution_mode: "dev",
    step,
    step_index: 0,
    step_row_id: stepRow!.id,
    persist_workflow_refs: true,
    llm_budget: new RunLlmBudget(null),
    clock,
  };
  return withRateLimitClockForTests({ now: () => clock.now(), sleep: async () => {} }, () =>
    runRequestStep({ ctx, step, scope: {} }),
  );
}

function pauseOf(r: { circuit_open_until: Date | null }): number | null {
  return r.circuit_open_until ? r.circuit_open_until.getTime() - clock.now() : null;
}

describe("a connector the provider rate-limits", () => {
  test("pauses for the Retry-After seconds and sends nothing while paused", async () => {
    freshClock();
    const id = await seedConnector("rl-seconds");
    stub.reply(429, { "retry-after": "120" });
    const before = stub.hits();
    const refused = await call(id);
    expect(refused.status).toBe("failed");
    expect(stub.hits()).toBe(before + 1);
    const opened = await row(id);
    expect(opened.circuit_state).toBe("open");
    expect(pauseOf(opened)).toBe(120_000);

    clock.advanceBy(119_000);
    const blocked = await call(id);
    expect(blocked.error?.code).toBe("circuit_open");
    expect(stub.hits()).toBe(before + 1);
  });

  test("pauses until an HTTP-date Retry-After, and for the base when that date is past", async () => {
    freshClock();
    const future = await seedConnector("rl-date");
    stub.reply(429, { "retry-after": new Date(FROZEN_NOW + 600_000).toUTCString() });
    await call(future);
    expect(pauseOf(await row(future))).toBe(600_000);

    const past = await seedConnector("rl-past-date");
    stub.reply(429, { "retry-after": new Date(FROZEN_NOW - 600_000).toUTCString() });
    await call(past);
    expect(pauseOf(await row(past))).toBe(BASE_MS);
  });

  test("a refused write that is not repeated still pauses for the provider's Retry-After", async () => {
    freshClock();
    const id = await seedConnector("rl-write");
    stub.reply(429, { "retry-after": "240" });
    const before = stub.hits();
    await call(id, "POST");
    expect(stub.hits()).toBe(before + 1);
    expect(pauseOf(await row(id))).toBe(240_000);
  });

  test("caps the pause at 30 minutes", async () => {
    freshClock();
    const id = await seedConnector("rl-cap");
    stub.reply(429, { "retry-after": "7200" });
    await call(id);
    expect(pauseOf(await row(id))).toBe(30 * 60_000);
  });

  test("a rate-limit 403 opens the breaker instead of closing it", async () => {
    freshClock();
    const id = await seedConnector("rl-403");
    stub.reply(403, { "retry-after": "300", "x-ratelimit-remaining": "0" });
    await call(id);
    const r = await row(id);
    expect(r.circuit_state).toBe("open");
    expect(r.circuit_failure_count).toBe(1);
  });

  test("after the pause exactly one caller probes; its success closes the breaker", async () => {
    freshClock();
    const id = await seedConnector("rl-probe");
    stub.reply(429, { "retry-after": "60" });
    await call(id);
    clock.advanceBy(60_000);
    stub.reply(200);
    const before = stub.hits();
    const release = stub.hold();
    const probe = call(id);
    await waitFor(() => stub.hits() > before, { tries: 500, sleepMs: 10, label: "probe sent" });
    const others = await Promise.all([call(id), call(id), call(id)]);
    release();
    const probed = await probe;
    expect(stub.hits()).toBe(before + 1);
    expect(probed.status).toBe("succeeded");
    expect(others.map((r) => r.error?.code)).toEqual([
      "circuit_open",
      "circuit_open",
      "circuit_open",
    ]);
    const closed = await row(id);
    expect(closed.circuit_state).toBe("closed");
    expect(closed.circuit_failure_count).toBe(0);
    expect(closed.circuit_open_until).toBeNull();
    expect(closed.health_state).toBe("ok");
  });

  test("a failed probe doubles the pause", async () => {
    freshClock();
    const id = await seedConnector("rl-double");
    stub.reply(429);
    await call(id);
    expect(pauseOf(await row(id))).toBe(BASE_MS);
    clock.advanceBy(BASE_MS);
    await call(id);
    expect(pauseOf(await row(id))).toBe(2 * BASE_MS);
    clock.advanceBy(2 * BASE_MS);
    await call(id);
    expect(pauseOf(await row(id))).toBe(4 * BASE_MS);
  });

  test("opening for a rate limit marks the connector degraded, notifies and logs every re-open", async () => {
    freshClock();
    const id = await seedConnector("rl-notice");
    const warnings: Array<Record<string, unknown>> = [];
    const spy = spyOn(logger, "warn").mockImplementation((o: unknown) => {
      warnings.push(o as Record<string, unknown>);
    });
    try {
      stub.reply(429, { "retry-after": "60" });
      await call(id);
      clock.advanceBy(BASE_MS);
      await call(id);
    } finally {
      spy.mockRestore();
    }
    const r = await row(id);
    expect(r.health_state).toBe("degraded");
    expect(r.health_error_code).toBe("rate_limited");
    const emitted = await testDb.db
      .select()
      .from(events)
      .where(and(eq(events.tenant_id, tenantId), eq(events.type, "connector.health_changed")));
    expect(
      emitted.filter((e) => (e.payload as { connector_id?: string }).connector_id === id),
    ).toHaveLength(1);
    expect(
      warnings.filter((w) => w.action === "connector.circuit.opened" && w.connector_id === id),
    ).toHaveLength(2);
  });
});

describe("concurrent refusals", () => {
  test("three refusals in flight together open the pause once at the base", async () => {
    freshClock();
    const id = await seedConnector("rl-concurrent");
    stub.reply(429, { "retry-after": "10" });
    const before = stub.hits();
    const release = stub.hold();
    const calls = [call(id), call(id), call(id)];
    await waitFor(() => stub.hits() === before + 3, {
      tries: 500,
      sleepMs: 10,
      label: "three refusals in flight",
    });
    const warnings: Array<Record<string, unknown>> = [];
    const spy = spyOn(logger, "warn").mockImplementation((o: unknown) => {
      warnings.push(o as Record<string, unknown>);
    });
    try {
      release();
      await Promise.all(calls);
    } finally {
      spy.mockRestore();
    }
    const r = await row(id);
    expect(r.circuit_state).toBe("open");
    expect(r.circuit_failure_count).toBe(3);
    expect(pauseOf(r)).toBe(BASE_MS);
    expect(
      warnings.filter((w) => w.action === "connector.circuit.opened" && w.connector_id === id),
    ).toHaveLength(1);
  });
});
