import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { executionSteps, externalMcpTasks } from "../../db/schema/index.ts";
import { runExecution } from "../engine.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-container");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("a task handle returned against synchronous for_each negotiation stops before a second dispatch", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "for-each rejects unexpected task handle",
    steps: [
      {
        kind: "transform",
        id: "items",
        language: "javascript",
        expression: "return [{ id: 1 }, { id: 2 }];",
      },
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
        for_each: "(sourceData) => sourceData.items.data",
      },
    ],
  });
  const result = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  expect(result.status).toBe("failed");
  expect(remote.toolCalls).toBe(1);
  expect(result.steps.find((step) => step.step_key === "remote")?.error).toMatchObject({
    code: "mcp_task_container_unsupported",
  });
  const tasks = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, result.execution_id),
      ),
    );
  expect(tasks).toHaveLength(0);
});

test("a task handle inside a parallel branch remains a visible container failure", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "parallel rejects unexpected task handle",
    steps: [
      { kind: "parallel", id: "parallel", branches: [["remote"], ["sibling"]] },
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
        on_error: "continue",
      },
      { kind: "transform", id: "sibling", expression: "return { completed: true };" },
    ],
  });
  const result = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  expect(result.status).toBe("failed");
  expect(remote.toolCalls).toBe(1);
  expect(result.steps.find((step) => step.step_key === "parallel")?.error).toMatchObject({
    code: "mcp_task_container_unsupported",
  });
  const [remoteStep] = await ctx.testDb.db
    .select({ status: executionSteps.status, error: executionSteps.error })
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, result.execution_id),
        eq(executionSteps.step_key, "remote"),
      ),
    );
  expect(remoteStep).toMatchObject({
    status: "failed",
    error: { code: "mcp_task_container_unsupported" },
  });
});
