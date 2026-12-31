import { describe, expect, test } from "bun:test";
import { and, asc, eq } from "drizzle-orm";
import { auditLog, conversationToolCalls, taskRuns } from "../../db/schema/index.ts";
import { sweepTenantTasks } from "../../scheduler/task-sweep.ts";
import { completeTaskRun, rejectTaskRunResult, type Task, updateTask } from "../../tasks/index.ts";
import { advanceTaskRun } from "../../tasks/run-driver.ts";
import { now as clockNow } from "../../utils/clock.ts";
import { enqueueTaskRunTurn } from "./task-run-turn.ts";
import {
  clearQueue,
  db,
  deliveredPlan,
  jobOf,
  ownedTask,
  runRow,
  type StartedRun,
  script,
  startedRun,
  taskInput,
  useTaskRunQueue,
  type Workspace,
  workQueuedTurn,
  workspace,
} from "./task-run-turn-fixtures.ts";

useTaskRunQueue("task_run_turn_setup_confirmation");

async function queuedRun(w: Workspace, task: Task): Promise<StartedRun> {
  const run = await startedRun(w, task);
  await clearQueue();
  await enqueueTaskRunTurn(db, jobOf(w, run));
  return run;
}

async function deliver(w: Workspace, run: StartedRun): Promise<void> {
  script(run.conversation_id, [
    {
      tool: "update_playbook",
      args: { expected_revision: 1, plan: await deliveredPlan(w, run.conversation_id) },
    },
    { text: "The report is sent." },
  ]);
  expect(await workQueuedTurn()).toBe(true);
}

async function runAudit(w: Workspace, run: StartedRun) {
  return await db
    .select({
      action: auditLog.action,
      actor_type: auditLog.actor_type,
      actor_id: auditLog.actor_id,
      metadata: auditLog.metadata,
    })
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, w.tenant_id), eq(auditLog.resource_id, run.id)))
    .orderBy(asc(auditLog.ts), asc(auditLog.id));
}

async function confirm(w: Workspace, run: StartedRun): Promise<void> {
  await completeTaskRun({ tenant_id: w.tenant_id, principal: w.owner, task_run_id: run.id }, db);
}

describe("a task whose setup a person confirmed once", () => {
  test("the first result waits for the person, every later run of the same setup completes on its own", async () => {
    const w = await workspace();
    const task = await ownedTask(w);

    const first = await queuedRun(w, task);
    await deliver(w, first);
    expect(await runRow(w, first.id)).toMatchObject({
      state: "result_ready",
      result_basis_run_id: null,
    });
    await confirm(w, first);
    expect(await runRow(w, first.id)).toMatchObject({
      state: "completed",
      completed_by: w.owner.id,
      result_basis_run_id: null,
    });

    for (const _week of [1, 2]) {
      const next = await queuedRun(w, task);
      await deliver(w, next);
      expect(await runRow(w, next.id)).toMatchObject({
        state: "completed",
        completed_by: null,
        result_basis_run_id: first.id,
        result_ready_at: null,
      });
      const audit = await runAudit(w, next);
      expect(audit.map((entry) => entry.action)).not.toContain("task_run.result_ready");
      expect(audit.find((entry) => entry.action === "task_run.completed")).toMatchObject({
        actor_type: "system",
        actor_id: null,
        metadata: { result_basis_run_id: first.id, previous_state: "running" },
      });
    }
  }, 240_000);

  test("a later run whose connector refused access goes to the person instead of completing", async () => {
    const w = await workspace();
    const task = await ownedTask(w);
    const first = await queuedRun(w, task);
    await deliver(w, first);
    await confirm(w, first);

    const refused = await queuedRun(w, task);
    await db.insert(conversationToolCalls).values({
      tenant_id: w.tenant_id,
      conversation_id: refused.conversation_id,
      tool: "call_connector",
      input: { connector_id: "crm", method: "GET" },
      output: { status: 401, body: {}, metadata: { connector_slug: "crm", driver: "http" } },
      outcome: "ok",
    });
    await deliver(w, refused);
    const waiting = { state: "result_ready", completed_at: null };
    expect(await runRow(w, refused.id)).toMatchObject(waiting);
    await sweepTenantTasks(db, w.tenant_id, new Date(clockNow()));
    expect(await runRow(w, refused.id)).toMatchObject(waiting);
  }, 240_000);

  test("a change to the task asks once more, and the new confirmation carries the runs after it", async () => {
    const w = await workspace();
    const input = taskInput();
    const task = await ownedTask(w, input);
    const first = await queuedRun(w, task);
    await deliver(w, first);
    await confirm(w, first);

    const { task: changed } = await updateTask(
      {
        tenant_id: w.tenant_id,
        principal: w.owner,
        task_id: task.id,
        input: { ...input, done_when: "The report is in the shared inbox", expected_revision: 1 },
      },
      db,
    );
    const afterChange = await queuedRun(w, changed);
    await deliver(w, afterChange);
    expect(await runRow(w, afterChange.id)).toMatchObject({
      state: "result_ready",
      result_basis_run_id: null,
    });
    await confirm(w, afterChange);

    const following = await queuedRun(w, changed);
    await deliver(w, following);
    expect(await runRow(w, following.id)).toMatchObject({
      state: "completed",
      completed_by: null,
      result_basis_run_id: afterChange.id,
    });
  }, 240_000);

  test("a result the person sent back is shown to the person again after the rework", async () => {
    const w = await workspace();
    const task = await ownedTask(w);
    const first = await queuedRun(w, task);
    await deliver(w, first);
    await confirm(w, first);

    const second = await queuedRun(w, task);
    await deliver(w, second);
    expect(await runRow(w, second.id)).toMatchObject({ state: "completed" });

    const third = await startedRun(w, task);
    await clearQueue();
    await db
      .update(taskRuns)
      .set({ state: "result_ready", result_ready_at: new Date(clockNow()) })
      .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, third.id)));
    await rejectTaskRunResult(
      { tenant_id: w.tenant_id, principal: w.owner, task_run_id: third.id },
      db,
    );
    expect(await runRow(w, third.id)).toMatchObject({ state: "running" });
    expect((await runRow(w, third.id))?.result_rejected_at).toBeInstanceOf(Date);
    await enqueueTaskRunTurn(db, jobOf(w, third));
    await deliver(w, third);
    expect(await runRow(w, third.id)).toMatchObject({
      state: "result_ready",
      result_basis_run_id: null,
    });
  }, 240_000);

  test("a result that was already waiting is completed by the next sweep once the setup is confirmed", async () => {
    const w = await workspace();
    const task = await ownedTask(w);
    const first = await queuedRun(w, task);
    await deliver(w, first);
    const waiting = await queuedRun(w, task);
    await deliver(w, waiting);
    expect(await runRow(w, waiting.id)).toMatchObject({ state: "result_ready" });
    const at = new Date(clockNow());

    expect(
      await advanceTaskRun(db, { tenant_id: w.tenant_id, task_run_id: waiting.id, now: at }),
    ).toBe("idle");
    await confirm(w, first);
    expect(
      await advanceTaskRun(db, { tenant_id: w.tenant_id, task_run_id: waiting.id, now: at }),
    ).toBe("observed");
    expect(await runRow(w, waiting.id)).toMatchObject({
      state: "completed",
      completed_by: null,
      result_basis_run_id: first.id,
    });
    const completed = (await runAudit(w, waiting)).find(
      (entry) => entry.action === "task_run.completed",
    );
    expect(completed).toMatchObject({
      actor_type: "system",
      metadata: { previous_state: "result_ready", result_basis_run_id: first.id },
    });
  }, 240_000);

  test("a result sent back after the confirmation asks again, and the sweep then carries the next run on the newer confirmation", async () => {
    const w = await workspace();
    const task = await ownedTask(w);
    const first = await queuedRun(w, task);
    await deliver(w, first);
    await confirm(w, first);

    const sentBack = await startedRun(w, task);
    await clearQueue();
    await db
      .update(taskRuns)
      .set({ state: "result_ready", result_ready_at: new Date(clockNow()) })
      .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, sentBack.id)));
    await rejectTaskRunResult(
      { tenant_id: w.tenant_id, principal: w.owner, task_run_id: sentBack.id },
      db,
    );
    await enqueueTaskRunTurn(db, jobOf(w, sentBack));
    await deliver(w, sentBack);
    expect(await runRow(w, sentBack.id)).toMatchObject({ state: "result_ready" });

    const after = await queuedRun(w, task);
    await deliver(w, after);
    expect(await runRow(w, after.id)).toMatchObject({
      state: "result_ready",
      result_basis_run_id: null,
    });

    await sweepTenantTasks(db, w.tenant_id, new Date(clockNow()));
    expect(await runRow(w, after.id)).toMatchObject({ state: "result_ready" });

    await confirm(w, sentBack);
    await sweepTenantTasks(db, w.tenant_id, new Date(clockNow()));
    expect(await runRow(w, after.id)).toMatchObject({
      state: "completed",
      completed_by: null,
      result_basis_run_id: sentBack.id,
    });
  }, 240_000);
});
