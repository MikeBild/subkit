import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import { auditLog, externalMcpTasks } from "../../db/schema/index.ts";
import { pollOne } from "../../queue/handlers/mcp-task-poll.ts";
import { readWorkflowState } from "../../workflow-state/index.ts";
import { runExecution } from "../engine.ts";
import { planResume } from "../recovery.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createMockServer, createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-results");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("a settled MCP task writes state once for a downstream state read after a retried poll", async () => {
  remote.toolCalls = 0;
  remote.gets = 0;
  remote.status = "working";
  remote.result = { content: [], structuredContent: { cursor: "cursor-42" } };
  const requested: string[] = [];
  const mock = await createMockServer((req, res) => {
    requested.push(req.url ?? "");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true }));
  });
  try {
    const { workflow_id } = await createWorkflowRow(ctx, {
      name: "task settlement writes state",
      steps: [
        {
          kind: "request",
          id: "remote",
          connector_id: connectorId,
          protocol: "mcp",
          mcp: { operation: "call_tool", tool: "long_task", arguments: {} },
          state_write: { key: "cursor", value_path: "structured_content.cursor" },
        },
        {
          kind: "request",
          id: "downstream",
          method: "GET",
          url: `${mock.baseUrl}/downstream`,
          side_effects: "read",
          query: { cursor: "${state.cursor}" },
          state_read: { key: "cursor", into_var: "cursor", default_value: null },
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
    remote.status = "completed";
    const boss = { send: async () => "job" } as never;
    await pollOne(ctx.testDb.db, boss, {
      tenant_id: ctx.tenantId,
      external_task_id: task!.id,
    });
    await pollOne(ctx.testDb.db, boss, {
      tenant_id: ctx.tenantId,
      external_task_id: task!.id,
    });
    expect(
      await readWorkflowState(ctx.testDb.db, ctx.tenantId, workflow_id, "cursor"),
    ).toMatchObject({ value: "cursor-42" });
    const [audit] = await ctx.testDb.db
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, ctx.tenantId),
          eq(auditLog.action, AuditAction.STATE_WRITE),
          eq(auditLog.resource_id, workflow_id),
        ),
      );
    expect(audit?.count).toBe(1);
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
        crash_claimed: resumed.claimed,
      },
    });
    expect(final.status).toBe("succeeded");
    expect(requested).toEqual(["/downstream?cursor=cursor-42"]);
  } finally {
    await mock.close();
  }
});
