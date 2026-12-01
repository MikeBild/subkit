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
  const fixture = await createMcpTaskFixture("mcp-task-error-policy");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

async function settle(policy: "all" | undefined) {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  remote.result = {
    isError: true,
    content: [{ type: "text", text: "partial result" }],
    structuredContent: { accepted: 41 },
  };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: `deferred error policy ${policy ?? "default"}`,
    steps: [
      {
        kind: "request",
        id: "remote",
        connector_id: connectorId,
        protocol: "mcp",
        mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
        data_selector: "$.structured_content.accepted",
        ...(policy ? { error_policy: policy } : {}),
      },
      { kind: "transform", id: "downstream", expression: "return input.scope.remote.data + 1;" },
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
  return { parked, workflow_id };
}

test('a completed remote error with error_policy "all" retains data and resumes downstream', async () => {
  const { parked, workflow_id } = await settle("all");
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
  expect(step?.status).toBe("succeeded");
  expect(step?.output_preview).toEqual({
    value: 41,
    warnings: [expect.objectContaining({ code: "mcp_remote_error" })],
  });
  expect(step?.retry_count).toBe(0);
  expect(step?.request_meta).toMatchObject({
    driver: "mcp",
    operation: "tools/call",
    extras: { external_mcp_task: { task_id: "remote-task-1", status: "completed" } },
  });
  expect((step?.request_meta as { bytes_in?: number } | null)?.bytes_in).toBeGreaterThan(0);
  const resume = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(resume.kind).toBe("run");
  if (resume.kind !== "run") throw new Error("accepted task did not make a resume plan");
  const final = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
    options: {
      existing_execution_id: parked.execution_id,
      crash_resume: resume.crash_resume,
      crash_claimed: resume.claimed,
    },
  });
  expect(final.status).toBe("succeeded");
  expect(final.output).toBe(42);
  expect(remote.toolCalls).toBe(1);
});

test("a completed remote error uses the normal failure policy by default", async () => {
  const { parked } = await settle(undefined);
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
  expect(step?.status).toBe("failed");
  expect(step?.error).toMatchObject({ code: "mcp_remote_error" });
  expect(step?.output_preview).toEqual({
    content: [{ type: "text", text: "partial result" }],
    structured_content: { accepted: 41 },
  });
  expect(step?.retry_count).toBe(0);
  expect(step?.request_meta).toMatchObject({
    driver: "mcp",
    extras: { external_mcp_task: { status: "completed" } },
  });
  const [execution] = await ctx.testDb.db
    .select({ status: executions.status })
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, parked.execution_id)));
  expect(execution?.status).toBe("failed");
});
