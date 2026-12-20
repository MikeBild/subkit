import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { getExecutionOperation, listExecutionsOperation } from "../../api/operations/executions.ts";
import type { ToolContext } from "../../conversations/tools/index.ts";
import { executions, scheduleOccurrences, workflowsSchedules } from "../../db/schema/index.ts";
import { withMissedSchedules } from "../../operator/schedule-missed-attention.ts";
import { adminPrincipal } from "../../test-helpers/principals.ts";
import { seedWorkflow } from "../../test-helpers/seed.ts";
import { createHttpTestServer, type HttpTestServer } from "./setup.ts";

const PLANNED = new Date("2026-11-21T03:00:00.000Z");
const LAST_PLANNED = new Date("2026-11-21T05:00:00.000Z");
const STARTED = new Date("2026-11-21T06:00:00.000Z");
const OCCURRENCE = {
  state: "ran_late",
  reason_code: "merged_missed",
  skipped_count: 2,
  planned_at: PLANNED.toISOString(),
};

let ctx: HttpTestServer;
let workflow_id: string;
let schedule_id: string;
let execution_id: string;
let manual_id: string;

beforeAll(async () => {
  ctx = await createHttpTestServer("execution_occurrence");
  const { workflow } = await seedWorkflow(ctx.db, {
    tenant_id: ctx.tenantId,
    slug: "late-report",
    name: "Late report",
    dag: {
      name: "Late report",
      slug: "late-report",
      steps: [{ kind: "transform", id: "a", expression: "return 1;", language: "javascript" }],
    },
  });
  workflow_id = workflow.id;
  const [schedule] = await ctx.db
    .insert(workflowsSchedules)
    .values({ tenant_id: ctx.tenantId, workflow_id, cron: "0 * * * *" })
    .returning({ id: workflowsSchedules.id });
  schedule_id = schedule?.id ?? "";
  const run = (request_source: string) => ({
    tenant_id: ctx.tenantId,
    workflow_id,
    status: "succeeded" as const,
    request_source,
    execution_mode: "prod" as const,
    started_at: STARTED,
    finished_at: STARTED,
    created_at: STARTED,
  });
  const rows = await ctx.db
    .insert(executions)
    .values([run("scheduler"), run("api")])
    .returning({ id: executions.id });
  execution_id = rows[0]?.id ?? "";
  manual_id = rows[1]?.id ?? "";
  await ctx.db.insert(scheduleOccurrences).values({
    tenant_id: ctx.tenantId,
    workflow_id,
    schedule_id,
    due_at: PLANNED,
    last_due_at: LAST_PLANNED,
    started_at: STARTED,
    state: "ran_late",
    reason_code: "merged_missed",
    skipped_count: 2,
    execution_id,
  });
});

afterAll(async () => {
  await ctx?.cleanup();
});

async function read(path: string, apiKey = ctx.apiKey) {
  return fetch(`${ctx.baseUrl}${path}`, { headers: { Authorization: `Bearer ${apiKey}` } });
}

describe("a run names the planned time it stands for", () => {
  test("the detail and the list carry the occurrence, a manual run carries null", async () => {
    const detail = await (await read(`/v1/executions/${execution_id}`)).json();
    expect(detail).toMatchObject({ schedule_occurrence: OCCURRENCE });
    const manual = await (await read(`/v1/executions/${manual_id}`)).json();
    expect(manual).toMatchObject({ schedule_occurrence: null });
    const list = (await (await read(`/v1/executions?workflow_id=${workflow_id}`)).json()) as {
      items: { id: string; schedule_occurrence: unknown }[];
    };
    expect(list.items.find((item) => item.id === execution_id)?.schedule_occurrence).toEqual(
      OCCURRENCE,
    );
  });

  test("get_execution and list_executions return the same field", async () => {
    const scope = {
      db: ctx.db,
      tenant_id: ctx.tenantId,
      principal: adminPrincipal(ctx.tenantId),
    } as Parameters<typeof getExecutionOperation.handler>[0];
    const oneInput = { id: execution_id, with_workflow_name: false };
    const one = await getExecutionOperation.handler(scope, oneInput);
    expect(
      getExecutionOperation.tool?.toResult(one, oneInput, {} as ToolContext, undefined),
    ).toMatchObject({
      ok: true,
      data: { execution: { id: execution_id, schedule_occurrence: OCCURRENCE } },
    });
    const manyInput = { options: { workflow_id }, enrich: false };
    const many = await listExecutionsOperation.handler(scope, manyInput);
    expect(
      listExecutionsOperation.tool?.toResult(many, manyInput, {} as ToolContext, undefined),
    ).toMatchObject({
      ok: true,
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({ id: execution_id, schedule_occurrence: OCCURRENCE }),
          expect.objectContaining({ id: manual_id, schedule_occurrence: null }),
        ]),
      },
    });
  });

  test("the field survives the deletion of the schedule", async () => {
    await ctx.db.transaction(async (tx) => {
      await tx.delete(workflowsSchedules).where(eq(workflowsSchedules.id, schedule_id));
    });
    const detail = await (await read(`/v1/executions/${execution_id}`)).json();
    expect(detail).toMatchObject({ schedule_occurrence: OCCURRENCE });
    const [schedule] = await ctx.db
      .insert(workflowsSchedules)
      .values({ id: schedule_id, tenant_id: ctx.tenantId, workflow_id, cron: "0 * * * *" })
      .returning({ id: workflowsSchedules.id });
    expect(schedule?.id).toBe(schedule_id);
  });
});

describe("missed planned runs need attention once per schedule", () => {
  const empty = () => ({ sources: {}, candidates: [], status: null });
  const missed = (due: string, reason_code: string, skipped_count: number) => ({
    tenant_id: ctx.tenantId,
    workflow_id,
    schedule_id,
    due_at: new Date(due),
    last_due_at: new Date(due),
    state: "skipped" as const,
    reason_code,
    skipped_count,
  });

  test("runs missed after the last success are one entry, excluded days are none", async () => {
    await ctx.db
      .insert(scheduleOccurrences)
      .values([
        missed("2026-11-21T04:00:00.000Z", "failure_backoff", 9),
        missed("2026-11-21T08:00:00.000Z", "calendar_weekend", 5),
      ]);
    expect((await withMissedSchedules(ctx.db, ctx.tenantId, empty())).candidates).toEqual([]);
    await ctx.db
      .insert(scheduleOccurrences)
      .values([
        missed("2026-11-21T09:00:00.000Z", "failure_backoff", 2),
        missed("2026-11-21T12:00:00.000Z", "input_required", 1),
      ]);
    const { candidates } = await withMissedSchedules(ctx.db, ctx.tenantId, empty());
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.item).toMatchObject({
      id: `schedule-missed:${schedule_id}`,
      reason: "schedule_runs_missed",
      counts: { missed_runs: 3 },
      since: "2026-11-21T09:00:00.000Z",
      detail: "failure_backoff, input_required",
    });
  });

  test("a workflow that already needs attention gets no second entry", async () => {
    const first = await withMissedSchedules(ctx.db, ctx.tenantId, empty());
    const again = await withMissedSchedules(ctx.db, ctx.tenantId, first);
    expect(again.candidates).toHaveLength(1);
  });

  test("another tenant sees nothing and the next success clears the entry", async () => {
    const other = "00000000-0000-4000-8000-0000000000ff";
    expect((await withMissedSchedules(ctx.db, other, empty())).candidates).toEqual([]);
    const after = new Date("2026-11-21T13:00:00.000Z");
    await ctx.db.insert(executions).values({
      tenant_id: ctx.tenantId,
      workflow_id,
      status: "succeeded",
      request_source: "scheduler",
      execution_mode: "prod",
      started_at: after,
      finished_at: after,
      created_at: after,
    });
    expect((await withMissedSchedules(ctx.db, ctx.tenantId, empty())).candidates).toEqual([]);
  });
});
