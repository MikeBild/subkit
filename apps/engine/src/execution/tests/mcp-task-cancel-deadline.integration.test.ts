import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { executionSteps, executions, externalMcpTasks } from "../../db/schema/index.ts";
import { pollOne } from "../../queue/handlers/mcp-task-poll.ts";
import { cancelExecutionRequest } from "../control-service.ts";
import { runExecution } from "../engine.ts";
import { requestExecutionAbort } from "../state.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-cancel-deadline");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("a cancelled task is reconciled before its expired workflow deadline", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "cancelled task beats deadline",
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
  const run = await runExecution({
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
        eq(externalMcpTasks.execution_id, run.execution_id),
      ),
    );
  const boss = { send: async () => "job", findJobs: async () => [] } as never;
  await cancelExecutionRequest(ctx.testDb.db, {
    principal: {
      id: "00000000-0000-4000-8000-000000000001",
      kind: "user",
      tenant_id: ctx.tenantId,
      roles: ["admin"],
      provider: "test",
    },
    execution_id: run.execution_id,
    request_source: "api",
    boss,
  });
  await ctx.testDb.db
    .update(executions)
    .set({ started_at: new Date(0) })
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  const job = { tenant_id: ctx.tenantId, external_task_id: task!.id };
  await pollOne(ctx.testDb.db, boss, job);
  expect(remote.gets).toBe(1);
  expect(remote.status).toBe("cancelled");
  const [pending] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(eq(externalMcpTasks.id, task!.id));
  expect(pending?.status).toBe("working");
  expect(pending?.next_poll_at?.getTime()).toBeGreaterThan(pending!.updated_at.getTime());
  await pollOne(ctx.testDb.db, boss, job);
  const [receipt] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(eq(externalMcpTasks.id, task!.id));
  expect(receipt).toMatchObject({ status: "cancelled", next_poll_at: null });
  const [execution] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  expect(execution?.status).toBe("aborted");
  const [step] = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, run.execution_id),
        eq(executionSteps.step_key, "remote"),
      ),
    );
  expect(step?.status).toBe("aborted");
  expect(step?.error).toMatchObject({ code: "aborted" });
});

test("an abort request fences a terminal poll before it can resume the execution", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "completed";
  remote.result = { content: [], structuredContent: { value: 42 } };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "abort fences completed task",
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
  const run = await runExecution({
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
        eq(externalMcpTasks.execution_id, run.execution_id),
      ),
    );
  expect(
    await requestExecutionAbort(ctx.testDb.db, {
      tenant_id: ctx.tenantId,
      execution_id: run.execution_id,
      actor_type: "user",
      actor_id: "00000000-0000-4000-8000-000000000001",
      request_source: "api",
    }),
  ).toBe(true);
  const sends: unknown[] = [];
  const boss = {
    send: async (...args: unknown[]) => {
      sends.push(args);
      return "job";
    },
    findJobs: async () => [],
  } as never;
  await pollOne(ctx.testDb.db, boss, { tenant_id: ctx.tenantId, external_task_id: task!.id });
  expect(remote.gets).toBe(1);
  expect(sends).toHaveLength(0);
  const [receipt] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(eq(externalMcpTasks.id, task!.id));
  expect(receipt).toMatchObject({ status: "completed", next_poll_at: null });
  const [waiting] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  expect(waiting?.status).toBe("waiting_for_mcp_task");
  await cancelExecutionRequest(ctx.testDb.db, {
    principal: {
      id: "00000000-0000-4000-8000-000000000001",
      kind: "user",
      tenant_id: ctx.tenantId,
      roles: ["admin"],
      provider: "test",
    },
    execution_id: run.execution_id,
    request_source: "api",
    boss,
  });
  const [aborted] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  expect(aborted?.status).toBe("aborted");
});
