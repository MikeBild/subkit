import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { executionSteps, executions, externalMcpTasks } from "../../db/schema/index.ts";
import { pollOne } from "../../queue/handlers/mcp-task-poll.ts";
import { cancelExecutionRequest } from "../control-service.ts";
import { runExecution } from "../engine.ts";
import { planResume } from "../recovery.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-resume");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("an external MCP task parks, survives recovery, and resumes downstream exactly once", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  remote.result = { content: [], structuredContent: { value: 41 } };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "task-resume",
    steps: [
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
        data_selector: "$.structured_content.value",
      },
      {
        kind: "transform",
        id: "downstream",
        language: "javascript",
        expression: "return input.scope.remote.data + 1;",
      },
    ],
  });
  const parked = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  expect(parked.status).toBe("waiting_for_mcp_task");
  expect(remote.toolCalls).toBe(1);
  const [execution] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, parked.execution_id)));
  expect(execution?.status).toBe("waiting_for_mcp_task");
  const [task] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, parked.execution_id),
      ),
    );
  expect(task?.remote_task_id).toBe("remote-task-1");

  const recovery = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(recovery).toEqual({ kind: "skip", reason: "waiting_for_mcp_task" });
  expect(remote.toolCalls).toBe(1);

  remote.status = "completed";
  const sent: Array<{ queue: string; data: unknown }> = [];
  await pollOne(
    ctx.testDb.db,
    {
      send: async (queue: string, data: unknown) => {
        sent.push({ queue, data });
        return "job";
      },
    } as never,
    {
      tenant_id: ctx.tenantId,
      external_task_id: task!.id,
    },
  );
  expect(remote.gets).toBe(1);
  expect(sent).toHaveLength(1);
  const resumed = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(resumed.kind).toBe("run");
  if (resumed.kind !== "run") throw new Error("completed task did not make a resume plan");
  const final = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
    options: {
      existing_execution_id: parked.execution_id,
      crash_resume: resumed.crash_resume,
      step_summary_fixtures: resumed.crash_summaries,
      crash_claimed: resumed.claimed,
    },
  });
  expect(final.status).toBe("succeeded");
  expect(final.output).toBe(42);
  const [remoteRow] = await ctx.testDb.db
    .select({ duration_ms: executionSteps.duration_ms, retry_count: executionSteps.retry_count })
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, parked.execution_id),
        eq(executionSteps.step_key, "remote"),
      ),
    );
  expect(final.steps.find((step) => step.step_key === "remote")).toMatchObject({
    status: "succeeded",
    duration_ms: remoteRow?.duration_ms,
    retry_count: remoteRow?.retry_count,
  });
  expect(final.steps.map((step) => step.step_key)).toContain("downstream");
  expect(remote.toolCalls).toBe(1);
  const steps = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, parked.execution_id),
      ),
    );
  expect(steps.filter((step) => step.step_key === "remote")).toHaveLength(1);
  expect(steps.find((step) => step.step_key === "remote")?.output_preview).toBe(41);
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
  expect(result.steps.find((step) => step.step_key === "remote")?.status).toBe("failed");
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
  const steps = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, result.execution_id),
      ),
    );
  expect(steps.filter((step) => step.step_key.startsWith("remote["))).toHaveLength(1);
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
  const tasks = await ctx.testDb.db
    .select({ id: externalMcpTasks.id })
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, result.execution_id),
      ),
    );
  expect(tasks).toHaveLength(0);
});

test("a settled task resumes after a completed parallel container", async () => {
  remote.toolCalls = 0;
  remote.status = "working";
  remote.result = { content: [], structuredContent: { value: 41 } };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "parallel before task",
    steps: [
      { kind: "transform", id: "before", expression: "return 40;" },
      { kind: "parallel", id: "parallel", branches: [["left"], ["right"]] },
      {
        kind: "transform",
        id: "left",
        expression: "return input.scope.before.data + 1;",
      },
      {
        kind: "transform",
        id: "right",
        expression: "return input.scope.before.data + 2;",
      },
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
        data_selector: "$.structured_content.value",
      },
      {
        kind: "transform",
        id: "downstream",
        expression:
          "return { parallel: input.scope.parallel.data, prior: input.scope.before.data, remote: input.scope.remote.data };",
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
  const [parallelBeforePause] = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, parked.execution_id),
        eq(executionSteps.step_key, "parallel"),
      ),
    );
  const parallelDataBeforePause = parallelBeforePause?.output_preview;
  expect(parallelDataBeforePause).toMatchObject([
    { left: { data: 41, error: null } },
    { right: { data: 42, error: null } },
  ]);
  remote.status = "completed";
  await pollOne(ctx.testDb.db, { send: async () => "job" } as never, {
    tenant_id: ctx.tenantId,
    external_task_id: task!.id,
  });
  const resumed = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(resumed.kind).toBe("run");
  if (resumed.kind !== "run") throw new Error("completed task did not make a resume plan");
  expect(resumed.crash_resume.parallel).toMatchObject({
    data: parallelDataBeforePause,
    error: null,
  });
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
  expect(final.status).toBe("succeeded");
  expect(final.output).toEqual({
    parallel: parallelDataBeforePause,
    prior: 40,
    remote: 41,
  });
  expect(remote.toolCalls).toBe(1);
  const rows = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, parked.execution_id),
      ),
    );
  expect(rows.filter((row) => row.step_key === "before")).toHaveLength(1);
  expect(rows.filter((row) => row.step_key === "parallel")).toHaveLength(1);
  expect(rows.filter((row) => row.step_key === "left")).toHaveLength(1);
  expect(rows.filter((row) => row.step_key === "right")).toHaveLength(1);
  expect(rows.find((row) => row.step_key === "parallel")?.output_preview).toEqual(
    parallelDataBeforePause,
  );
});

test.each([
  ["failed", "mcp_task_failed"],
  ["cancelled", "mcp_task_cancelled"],
] as const)(
  "a %s task with on_error continue resumes downstream",
  async (taskStatus, expectedError) => {
    remote.toolCalls = 0;
    remote.status = "working";
    const { workflow_id } = await createWorkflowRow(ctx, {
      name: "continued external task failure",
      steps: [
        {
          kind: "request",
          id: "remote",
          connector_id: connectorId,
          protocol: "mcp",
          mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
          on_error: "continue",
        },
        {
          kind: "transform",
          id: "downstream",
          expression: "return input.scope.remote.error.code;",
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
    remote.status = taskStatus;
    await pollOne(ctx.testDb.db, { send: async () => "job" } as never, {
      tenant_id: ctx.tenantId,
      external_task_id: task!.id,
    });
    const resumed = await planResume(ctx.testDb.db, {
      tenant_id: ctx.tenantId,
      execution_id: parked.execution_id,
    });
    expect(resumed.kind).toBe("run");
    if (resumed.kind !== "run")
      throw new Error("continued task failure did not make a resume plan");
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
    expect(final.status).toBe("succeeded");
    expect(final.output).toBe(expectedError);
    expect(final.warnings).toContainEqual(
      expect.objectContaining({ code: "step_failed_continued" }),
    );
  },
);

test("a terminal task failure settles the execution and emits a failed step exactly once", async () => {
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "failed external task",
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
  remote.status = "failed";
  await pollOne(ctx.testDb.db, { send: async () => "job" } as never, {
    tenant_id: ctx.tenantId,
    external_task_id: task!.id,
  });
  const [execution] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  expect(execution?.status).toBe("failed");
  expect(execution?.failure).toMatchObject({ error_code: "mcp_task_failed", step_id: "remote" });
  const rows = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, run.execution_id),
      ),
    );
  expect(rows).toHaveLength(1);
  expect(rows[0]?.status).toBe("failed");
});

test("aborting a parked execution cancels the remote task and stops polling after acknowledgement", async () => {
  remote.status = "working";
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "abort parked task",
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
  expect(run.status).toBe("waiting_for_mcp_task");
  const boss = { send: async () => "job", findJobs: async () => [] } as never;
  expect(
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
    }),
  ).toEqual({ applied: true });
  const [task] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.execution_id, run.execution_id),
      ),
    );
  expect(task?.cancelled_at).toBeInstanceOf(Date);
  const job = { tenant_id: ctx.tenantId, external_task_id: task!.id };
  await pollOne(ctx.testDb.db, boss, job);
  expect(remote.status).toBe("cancelled");
  await pollOne(ctx.testDb.db, boss, job);
  const [receipt] = await ctx.testDb.db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, ctx.tenantId),
        eq(externalMcpTasks.id, job.external_task_id),
      ),
    );
  expect(receipt?.next_poll_at).toBeNull();
  const [execution] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, run.execution_id)));
  expect(execution?.status).toBe("aborted");
});
