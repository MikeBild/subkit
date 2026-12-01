import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { executionSteps, executions, externalMcpTasks } from "../../db/schema/index.ts";
import { pollOne } from "../../queue/handlers/mcp-task-poll.ts";
import { runExecution } from "../engine.ts";
import { planResume } from "../recovery.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-deadline");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("an expired original deadline ends a parked task even when the remote reports terminal", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "expired MCP task",
    timeout_ms: 60_000,
    steps: [
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
      },
    ],
  });
  const parked = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  const [task] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, parked.execution_id),
      ),
    );
  await ctx.testDb.db
    .update(executions)
    .set({ started_at: new Date(0) })
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, parked.execution_id)));
  remote.status = "completed";
  const sent: unknown[] = [];
  await pollOne(
    ctx.testDb.db,
    {
      send: async (...args: unknown[]) => {
        sent.push(args);
        return "job";
      },
    } as never,
    { tenant_id: ctx.tenantId, external_task_id: task!.id },
  );
  expect(remote.gets).toBe(0);
  expect(sent).toEqual([]);
  const [execution] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, parked.execution_id)));
  expect(execution?.status).toBe("timed_out");
  expect(execution?.failure).toMatchObject({ error_code: "workflow_timeout", step_id: "remote" });
  const [receipt] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(eq(externalMcpTasks.id, task!.id));
  expect(receipt).toMatchObject({ status: "timed_out", next_poll_at: null });
  const [step] = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, parked.execution_id),
        eq(executionSteps.step_key, "remote"),
      ),
    );
  expect(step?.status).toBe("timed_out");
});

test("resuming after a task settlement retains the original workflow deadline", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  remote.result = { content: [], structuredContent: { value: 41 } };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "MCP task resume keeps deadline",
    timeout_ms: 60_000,
    steps: [
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
      },
      { kind: "transform", id: "downstream", expression: "return 42;" },
    ],
  });
  const parked = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  const [task] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, parked.execution_id),
      ),
    );
  remote.status = "completed";
  await pollOne(ctx.testDb.db, { send: async () => "job" } as never, {
    tenant_id: ctx.tenantId,
    external_task_id: task!.id,
  });
  await ctx.testDb.db
    .update(executions)
    .set({ started_at: new Date(0) })
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, parked.execution_id)));
  const resumed = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(resumed.kind).toBe("run");
  if (resumed.kind !== "run") throw new Error("settled task did not make a resume plan");
  const final = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
    options: {
      existing_execution_id: parked.execution_id,
      crash_resume: resumed.crash_resume,
      crash_claimed: resumed.claimed,
    },
  });
  expect(final.status).toBe("timed_out");
  expect(final.steps.find((step) => step.step_key === "downstream")?.status).toBe("aborted");
});
