import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { getTool, type ToolContext, type ToolResult } from "../../../conversations/tools/index.ts";
import { executions } from "../../../db/schema/index.ts";
import type { ExecutionStatus } from "../../../execution/core/status.ts";
import { startScheduledTaskRun } from "../../../tasks/index.ts";
import { seedTenant, seedWorkflow } from "../../../test-helpers/seed.ts";
import { createTaskWorld, MISSING, type TaskWorld, taskBody } from "./task-golden-world.ts";

let world: TaskWorld;
let workflow: { tenant_id: string; workflow_id: string; workflow_version_id: string };
let foreign: typeof workflow;

type ExecutionSeed = Partial<typeof executions.$inferInsert>;

beforeAll(async () => {
  world = await createTaskWorld("run_control_tools", "tasks");
  const own = await seedWorkflow(world.ctx.db, { tenant_id: world.ctx.tenantId });
  workflow = {
    tenant_id: world.ctx.tenantId,
    workflow_id: own.workflow.id,
    workflow_version_id: own.version.id,
  };
  const other = await seedTenant(world.ctx.db);
  const theirs = await seedWorkflow(world.ctx.db, { tenant_id: other.id });
  foreign = {
    tenant_id: other.id,
    workflow_id: theirs.workflow.id,
    workflow_version_id: theirs.version.id,
  };
}, 120_000);

afterAll(async () => {
  await world.cleanup();
});

async function execution(status: ExecutionStatus, seed: ExecutionSeed = {}): Promise<string> {
  const [row] = await world.ctx.db
    .insert(executions)
    .values({ ...workflow, request_source: "api", execution_mode: "dev", status, ...seed })
    .returning({ id: executions.id });
  if (!row) throw new Error("execution was not seeded");
  return row.id;
}

async function stored(id: string) {
  const [row] = await world.ctx.db.select().from(executions).where(eq(executions.id, id));
  if (!row) throw new Error("execution is gone");
  return { status: row.status, abort_requested: row.abort_requested_at !== null };
}

async function actions(id: string): Promise<string[]> {
  const rows = (await world.auditTrail(id)) as Array<{ action: string }>;
  return rows.map((row) => row.action).sort();
}

function call(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext = world.toolCtx(world.owner),
): Promise<ToolResult> {
  const tool = getTool(name);
  if (!tool) throw new Error(`${name} is not registered`);
  return tool.execute(ctx, args);
}

function dataOf(result: ToolResult): Record<string, unknown> {
  if (!result.ok) throw new Error(`the tool failed: ${JSON.stringify(result)}`);
  return result.data as Record<string, unknown>;
}

async function newTask(overrides = {}): Promise<{ id: string; fingerprint: string }> {
  const created = await world.http("POST", "/v1/tasks", taskBody(overrides));
  expect(created.status).toBe(201);
  return created.body as { id: string; fingerprint: string };
}

async function taskView(id: string): Promise<Record<string, unknown>> {
  return (await world.http("GET", `/v1/tasks/${id}`)).body as Record<string, unknown>;
}

describe("abort_execution", () => {
  test("AC-1: a queued and a running run end like over HTTP, with the same audit actions", async () => {
    for (const status of ["queued", "running"] as const) {
      const [byTool, byHttp] = [await execution(status), await execution(status)];
      const answer = dataOf(await call("abort_execution", { execution_id: byTool }));
      expect((await world.http("POST", `/v1/executions/${byHttp}/cancel`)).status).toBe(202);
      expect(await stored(byTool)).toEqual(await stored(byHttp));
      expect(await actions(byTool)).toEqual(await actions(byHttp));
      expect(await actions(byTool)).toContain("execution.abort_requested");
      expect(answer).toMatchObject({
        execution_id: byTool,
        outcome: status === "queued" ? "stopped" : "stopping",
        changed: true,
      });
    }
  });

  test("the audit entry names the chat or the MCP client as the source", async () => {
    for (const [surface, source] of [
      ["chat", "chat"],
      ["mcp", "mcp"],
    ] as const) {
      const id = await execution("queued");
      await call("abort_execution", { execution_id: id }, world.toolCtx(world.owner, { surface }));
      expect(await world.auditTrail(id)).toContainEqual(
        expect.objectContaining({
          action: "execution.abort_requested",
          metadata: expect.objectContaining({ request_source: source }),
        }),
      );
    }
  });

  test("AC-2: a finished run stays as it is and the answer says so", async () => {
    for (const status of ["succeeded", "failed", "timed_out", "aborted"] as const) {
      const id = await execution(status);
      const answer = dataOf(await call("abort_execution", { execution_id: id }));
      expect(answer).toMatchObject({ outcome: "already_finished", status, changed: false });
      expect(answer.message).toContain("had already finished");
      expect(await stored(id)).toEqual({ status, abort_requested: false });
      expect(await actions(id)).toEqual([]);
    }
  });

  test("stopping twice, also at the same time, requests one stop", async () => {
    const id = await execution("running");
    const both = await Promise.all([
      call("abort_execution", { execution_id: id }),
      call("abort_execution", { execution_id: id }),
    ]);
    expect(both.map((result) => dataOf(result).outcome).sort()).toEqual([
      "already_stopping",
      "stopping",
    ]);
    expect(dataOf(await call("abort_execution", { execution_id: id })).message).toContain(
      "already stopping",
    );
    expect(await actions(id)).toEqual(["execution.abort_requested"]);
  });

  test("AC-7: unknown, foreign and invisible runs get the HTTP code, before anyone is asked", async () => {
    const hidden = await execution("running", {
      caller_context: {
        tenantId: world.ctx.tenantId,
        principalId: world.other.id,
        principalKind: "user",
        provider: "test",
        productId: "harmoniqs",
      },
    });
    const elsewhere = await execution("running", foreign);
    for (const id of [MISSING, hidden, elsewhere]) {
      const http = await world.http("POST", `/v1/executions/${id}/cancel`);
      expect(http.status).toBe(404);
      const code = (http.body as { code: string }).code;
      expect(await call("abort_execution", { execution_id: id })).toMatchObject({
        ok: false,
        error_code: code,
      });
      expect(
        await getTool("abort_execution")?.precheck?.(world.toolCtx(world.owner), {
          execution_id: id,
        }),
      ).toMatchObject({ ok: false, result: { error_code: code } });
    }
    expect((await stored(hidden)).abort_requested).toBe(false);
    expect((await stored(elsewhere)).abort_requested).toBe(false);
  });
});

describe("pause_task and resume_task", () => {
  test("AC-4: a paused task starts nothing on its schedule, its open run sleeps and continues", async () => {
    const { id } = await newTask({ name: "Paused by tool" });
    const run = (await world.http("POST", `/v1/tasks/${id}/runs`)).body as { id: string };
    const runState = async () =>
      (await world.http("GET", `/v1/task-runs/${run.id}`)).body as Record<string, unknown>;

    expect(dataOf(await call("pause_task", { task_id: id }))).toMatchObject({
      task_id: id,
      paused: true,
      changed: true,
    });
    expect(await taskView(id)).toMatchObject({ paused_reason: "owner_request" });
    expect((await taskView(id)).paused_at).not.toBeNull();
    expect(await runState()).toMatchObject({ state: "sleeping", sleep_reason: "paused" });

    expect(dataOf(await call("resume_task", { task_id: id }))).toMatchObject({
      paused: false,
      changed: true,
      run: { task_run_id: run.id, state: "running" },
    });
    expect((await taskView(id)).paused_at).toBeNull();
    expect(await runState()).toMatchObject({ state: "running", sleep_reason: null });
    expect(world.enqueued.at(-1)).toBe(run.id);
  });

  test("AC-4, AC-5: a paused schedule does not start and the standing permission is unchanged", async () => {
    const task = await newTask({
      name: "Scheduled",
      schedule_cron: "0 8 * * 1",
      schedule_timezone: "Europe/Berlin",
    });
    const owner = await world.browser(world.owner);
    const granted = await world.http(
      "POST",
      `/v1/tasks/${task.id}/grants`,
      {
        expected_fingerprint: task.fingerprint,
        valid_until: new Date(Date.now() + 30 * 86_400_000).toISOString(), // allow-wall-clock: grant window fixture
        max_runs: 5,
        expected_workflow_digests: {},
      },
      owner,
    );
    expect(granted.status).toBe(201);
    const grants = async () => (await world.http("GET", `/v1/tasks/${task.id}/grants`)).body;
    const before = { view: await taskView(task.id), grants: await grants() };
    expect(before.view.grant_live).toBe(true);

    await call("pause_task", { task_id: task.id });
    expect(await taskView(task.id)).toMatchObject({ grant_live: true, next_start_at: null });
    const start = await startScheduledTaskRun(
      {
        tenant_id: world.ctx.tenantId,
        task_id: task.id,
        trigger: "cron",
        now: new Date(Date.now() + 8 * 86_400_000), // allow-wall-clock: a week later the schedule is due
      },
      world.ctx.db,
    );
    expect(start).toMatchObject({ admitted: false, reason: "paused" });

    await call("resume_task", { task_id: task.id });
    const after = await taskView(task.id);
    expect(after.grant_live).toBe(before.view.grant_live);
    expect(after.fingerprint).toBe(before.view.fingerprint);
    expect(after.next_start_at).not.toBeNull();
    expect(await grants()).toEqual(before.grants);
  });

  test("the tools write the audit actions of the HTTP operations", async () => {
    const [byTool, byHttp] = [await newTask({ name: "A" }), await newTask({ name: "B" })];
    await call("pause_task", { task_id: byTool.id });
    await call("resume_task", { task_id: byTool.id });
    await world.http("POST", `/v1/tasks/${byHttp.id}/pause`);
    await world.http("POST", `/v1/tasks/${byHttp.id}/resume`);
    expect(await actions(byTool.id)).toEqual(await actions(byHttp.id));
    expect(await actions(byTool.id)).toContain("task.paused");
  });

  test("pausing twice and resuming an active task change nothing and say so", async () => {
    const { id } = await newTask({ name: "Twice" });
    const active = await taskView(id);
    expect(dataOf(await call("resume_task", { task_id: id }))).toMatchObject({ changed: false });
    expect(await taskView(id)).toEqual(active);
    await call("pause_task", { task_id: id });
    const paused = await taskView(id);
    expect(dataOf(await call("pause_task", { task_id: id }))).toMatchObject({ changed: false });
    expect(await taskView(id)).toEqual(paused);
    expect((await actions(id)).filter((action) => action === "task.paused")).toHaveLength(1);
  });

  test("AC-7: unknown and foreign tasks get the HTTP code, before anyone is asked", async () => {
    const { id } = await newTask({ name: "Not yours" });
    const stranger = world.toolCtx(world.other);
    for (const [name, verb] of [
      ["pause_task", "pause"],
      ["resume_task", "resume"],
    ] as const)
      for (const task_id of [id, MISSING]) {
        const http = await world.http(
          "POST",
          `/v1/tasks/${task_id}/${verb}`,
          undefined,
          world.other.key,
        );
        expect(http.status).toBe(404);
        const code = (http.body as { code: string }).code;
        expect(await call(name, { task_id }, stranger)).toMatchObject({
          ok: false,
          error_code: code,
        });
        expect(await getTool(name)?.precheck?.(stranger, { task_id })).toMatchObject({
          ok: false,
          result: { error_code: code },
        });
      }
    expect((await taskView(id)).paused_at).toBeNull();
  });

  test("AC-8: neither tool acts from inside a task run, and nobody is asked", async () => {
    const { id } = await newTask({ name: "Self" });
    const inside = world.toolCtx(world.owner);
    await inside.setDraft({
      ...inside.getDraft(),
      session: {
        ...inside.getDraft().session,
        task_run: {
          task_id: id,
          task_run_id: MISSING,
          environment: "dev",
          workflow_ids: [],
          connector_ids: [],
          web_search: false,
        },
      },
    } as never);
    for (const name of ["pause_task", "resume_task"]) {
      const refused = { ok: false, error_code: "task_tool_unavailable_in_run" };
      expect(await call(name, { task_id: id }, inside)).toMatchObject(refused);
      expect(await getTool(name)?.precheck?.(inside, { task_id: id })).toMatchObject({
        ok: false,
        result: refused,
      });
    }
    expect((await taskView(id)).paused_at).toBeNull();
  });
});
