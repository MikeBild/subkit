import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { executionSteps, executions } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { RunLlmBudget } from "../../../llm/accounting/index.ts";
import { getTestNow } from "../../../test-helpers/determinism/clock.ts";
import { createMockServer, type MockServer } from "../../../test-helpers/mock-http.ts";
import { seedTenant } from "../../../test-helpers/seed.ts";
import { type RequestStep, RequestStepSchema } from "../../../workflows/types.ts";
import type { StepRunContext } from "../../types.ts";
import { runRequestStep } from "../request.ts";

const TEST_NOW_MS = getTestNow();

let testDb: TestDb;
let tenantId: string;
let mock: MockServer;
let hits: string[] = [];
let source = "";
let status = 200;
let paged = false;
let contentType = "application/rss+xml";

beforeAll(async () => {
  testDb = await createTestDb("feed-response");
  const tenant = await seedTenant(testDb.db, {
    slug: "feed-response",
    display_name: "Feed requests",
  });
  tenantId = tenant.id;
  mock = await createMockServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    res.statusCode = status;
    res.setHeader("content-type", contentType);
    const page = new URL(req.url ?? "/", "http://mock").searchParams.get("page");
    res.end(paged && page !== "1" ? "<rss><channel/></rss>" : source);
  });
});

afterAll(async () => {
  await mock.close();
  await testDb.cleanup();
});

beforeEach(() => {
  hits = [];
  paged = false;
  status = 200;
  contentType = "application/rss+xml";
  source = `<rss version="2.0"><channel><item><title>News</title><link>https://example.com/1</link></item></channel></rss>`;
});

async function run(step: RequestStep) {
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
  if (!exec) throw new Error("exec insert failed");
  const [stepRow] = await testDb.db
    .insert(executionSteps)
    .values({
      tenant_id: tenantId,
      execution_id: exec.id,
      step_key: step.id,
      step_index: 0,
      kind: "request",
      status: "running",
      started_at: new Date(TEST_NOW_MS),
    })
    .returning({ id: executionSteps.id });
  if (!stepRow) throw new Error("step row insert failed");
  const ctx: StepRunContext = {
    db: testDb.db,
    tenant_id: tenantId,
    execution_id: exec.id,
    workflow_id: "",
    workflow_version_id: "",
    request_source: "api",
    parent_execution_id: null,
    depth: 0,
    signal: new AbortController().signal,
    scope: {},
    started_at: new Date(TEST_NOW_MS),
    workflow_slug: "test",
    trace_id: null,
    principal: null,
    execution_mode: "dev",
    step,
    step_index: 0,
    step_row_id: stepRow.id,
    persist_workflow_refs: true,
    llm_budget: new RunLlmBudget(null),
  };
  return runRequestStep({ ctx, step, scope: {} });
}

describe("AC-4: request feed responses", () => {
  const step = () =>
    RequestStepSchema.parse({
      id: "feed",
      kind: "request",
      url: mock.baseUrl,
      response_format: "feed",
      max_retries: 0,
    });
  test("saved HTTP request format normalizes RSS", async () => {
    const result = await run(step());
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual([
      {
        title: "News",
        link: "https://example.com/1",
        published_at: null,
        summary: "",
        id: "https://example.com/1",
      },
    ]);
    expect(hits).toHaveLength(1);
  });
  test("explicit feed mode also handles plain text without XML sniffing", async () => {
    contentType = "text/plain";
    const result = await run(step());
    expect(result.status).toBe("succeeded");
    expect(result.output).toBeArray();
  });
  test("invalid feeds fail with an actionable stable error", async () => {
    source = "<html/>";
    const result = await run(step());
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("request_invalid");
    expect(result.error?.message).toContain("feed");
  });
  test("paginated feed responses merge normalized items and stop on an empty page", async () => {
    paged = true;
    const request = RequestStepSchema.parse({
      ...step(),
      pagination: {
        strategy: "page",
        page_param: "page",
        limit_param: "limit",
        page_size: 1,
        start_page: 1,
        max_pages: 3,
      },
    });
    const result = await run(request);
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual([
      {
        title: "News",
        link: "https://example.com/1",
        published_at: null,
        summary: "",
        id: "https://example.com/1",
      },
    ]);
    expect(hits).toHaveLength(2);
  });
  test("requests without feed mode retain their text output", async () => {
    const result = await run(
      RequestStepSchema.parse({ id: "raw", kind: "request", url: mock.baseUrl }),
    );
    expect(result.status).toBe("succeeded");
    expect(result.output).toBe(source);
  });
  test("response filters operate on normalized feed fields", async () => {
    const request = RequestStepSchema.parse({
      ...step(),
      response_filters: [{ target: "KEYS", action: "MASK", pattern: "^title$", mask: "hidden" }],
    });
    const result = await run(request);
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual([
      {
        title: "hidden",
        link: "https://example.com/1",
        published_at: null,
        summary: "",
        id: "https://example.com/1",
      },
    ]);
  });
  test("HTTP errors retain their status classification", async () => {
    status = 404;
    source = "not found";
    const result = await run(step());
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("http_4xx");
  });
});
