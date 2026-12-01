import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { externalMcpTasks, llmUsage } from "../../db/schema/index.ts";
import { currentMonthBucket } from "../../llm/accounting/index.ts";
import { pollOne } from "../../queue/handlers/mcp-task-poll.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { runExecution } from "../engine.ts";
import { planResume } from "../recovery.ts";
import { prepareRun } from "../run/prepare.ts";
import { createMcpTaskFixture } from "./mcp-task-fixtures.ts";
import { createWorkflowRow, type EngineTestCtx } from "./setup.ts";

let ctx: EngineTestCtx;
let connectorId: string;
let remote: Awaited<ReturnType<typeof createMcpTaskFixture>>["remote"];
let cleanup: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const fixture = await createMcpTaskFixture("mcp-task-budget");
  ctx = fixture.ctx;
  connectorId = fixture.connectorId;
  remote = fixture.remote;
  cleanup = fixture.cleanup;
});

afterAll(async () => {
  await cleanup?.();
});

test("hydrates the original LLM budget after an MCP task park", async () => {
  remote.status = "working";
  remote.result = { content: [], structuredContent: { value: 41 } };
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: "task resume token budget",
    max_llm_tokens_per_run: 100,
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
  expect(parked.status).toBe("waiting_for_mcp_task");
  await ctx.testDb.db.insert(llmUsage).values({
    tenant_id: ctx.tenantId,
    flow: "workflow_step",
    model: "test",
    prompt_tokens: 50,
    completion_tokens: 50,
    total_tokens: 100,
    result: "success",
    month_bucket: currentMonthBucket(new Date(FROZEN_NOW)),
    execution_id: parked.execution_id,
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
  const resume = await planResume(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    execution_id: parked.execution_id,
  });
  expect(resume.kind).toBe("run");
  if (resume.kind !== "run") throw new Error("completed task did not make a resume plan");
  const prepared = await prepareRun(
    {
      db: ctx.testDb.db,
      tenant_id: ctx.tenantId,
      source: { kind: "saved", workflow_id },
      input: null,
      options: {
        existing_execution_id: parked.execution_id,
        crash_resume: resume.crash_resume,
        step_summary_fixtures: resume.crash_summaries,
        crash_claimed: resume.claimed,
      },
    },
    async () => {
      throw new Error("the resumed task fixture must not invoke a call step");
    },
  );
  expect(prepared.kind).toBe("ready");
  if (prepared.kind !== "ready") throw new Error("resume did not prepare");
  expect(() => prepared.env.llmBudget.checkPreCall(1)).toThrow("per-run LLM token cap exceeded");
});
