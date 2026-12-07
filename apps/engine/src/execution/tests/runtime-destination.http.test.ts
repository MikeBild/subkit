import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { getConfig, setConfigKey } from "../../config/loader.ts";
import { seedConnector } from "../../test-helpers/seed.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { runExecution } from "../engine.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  jsonResponse,
  type MockServer,
} from "./setup.ts";

let ctx: EngineTestCtx;
let mock: MockServer;
const hits: string[] = [];

beforeAll(async () => {
  ctx = await createEngineCtx("runtime-destination");
  mock = await createMockServer(async (req, res) => {
    hits.push(req.url ?? "");
    return jsonResponse(res, 200, { ok: true });
  });
});

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
});

const fetchStep = (allowed_hosts: unknown) => ({
  kind: "request",
  id: "fetch",
  method: "GET",
  url: "${input.url}",
  boundary: { variables: {}, max_body_bytes: 0, max_calls: 1, allowed_hosts },
});

const failure = async (name: string, allowed_hosts: unknown, url: string) => {
  const { workflow_id } = await createWorkflowRow(ctx, {
    name,
    steps: [fetchStep(allowed_hosts)],
  });
  const run = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: { url },
  });
  expect(run.status).toBe("failed");
  return run.steps.find((step) => step.step_key === "fetch")?.error as {
    code?: string;
    message?: string;
  };
};

describe("a runtime url under an allowed host list (#859)", () => {
  test("a url off the list fails closed before anything is sent", async () => {
    hits.length = 0;
    const error = await failure("off-the-list", ["docs.example.com"], `${mock.baseUrl}/data`);
    expect(error.code).toBe("request_host_not_allowed");
    expect(error.message).toContain("docs.example.com");
    expect(error.message).toContain("only https is allowed");
    expect(hits).toEqual([]);
  });

  test("a host list that was never pinned fails closed with its own code", async () => {
    hits.length = 0;
    const error = await failure("never-pinned", "${input.allowed_hosts}", `${mock.baseUrl}/data`);
    expect(error.code).toBe("request_destination_unbounded");
    expect(hits).toEqual([]);
  });
});

test("a workflow sends its HTTP request to the configured local connector in strict mode", async () => {
  await ensureTestConfig();
  const mode = getConfig().egress.mode;
  await setConfigKey("egress.mode", "strict", { force: true });
  try {
    const connector = await seedConnector(ctx.testDb.db, {
      tenant_id: ctx.tenantId,
      base_url: mock.baseUrl,
    });
    const workflow = await createWorkflowRow(ctx, {
      name: "Fetch local health",
      steps: [
        {
          id: "health",
          kind: "request",
          connector_id: connector.id,
          method: "GET",
          path: "/health",
        },
      ],
    });
    hits.length = 0;
    const result = await runExecution({
      db: ctx.testDb.db,
      tenant_id: ctx.tenantId,
      source: { kind: "saved", workflow_id: workflow.workflow_id },
      input: {},
    });
    expect(result.status).toBe("succeeded");
    expect(hits).toEqual(["/health"]);
  } finally {
    await setConfigKey("egress.mode", mode, { force: true });
  }
});

test("bug #1025: strict egress refuses connectorless loopback HTTP before dispatch", async () => {
  await ensureTestConfig();
  const previousMode = getConfig().egress.mode;
  await setConfigKey("egress.mode", "strict", { force: true });
  try {
    const workflow = await createWorkflowRow(ctx, {
      name: "Connectorless strict",
      steps: [{ id: "fetch", kind: "request", method: "GET", url: `${mock.baseUrl}/data` }],
    });
    hits.length = 0;
    const result = await runExecution({
      db: ctx.testDb.db,
      tenant_id: ctx.tenantId,
      source: { kind: "saved", workflow_id: workflow.workflow_id },
      input: {},
    });
    expect(result.status).toBe("failed");
    expect(result.steps.find((step) => step.step_key === "fetch")?.error).toMatchObject({
      code: "connection",
    });
    expect(hits).toEqual([]);
  } finally {
    await setConfigKey("egress.mode", previousMode, { force: true });
  }
});

test("bug #1025: permissive egress preserves connectorless loopback HTTP", async () => {
  await ensureTestConfig();
  const previousMode = getConfig().egress.mode;
  await setConfigKey("egress.mode", "permissive", { force: true });
  try {
    const workflow = await createWorkflowRow(ctx, {
      name: "Connectorless permissive",
      steps: [{ id: "fetch", kind: "request", method: "GET", url: `${mock.baseUrl}/data` }],
    });
    hits.length = 0;
    const result = await runExecution({
      db: ctx.testDb.db,
      tenant_id: ctx.tenantId,
      source: { kind: "saved", workflow_id: workflow.workflow_id },
      input: {},
    });
    expect(result.status).toBe("succeeded");
    expect(hits).toEqual(["/data"]);
  } finally {
    await setConfigKey("egress.mode", previousMode, { force: true });
  }
});
