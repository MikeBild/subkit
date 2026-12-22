import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { expireDueElicitations } from "../conversations/elicitation-expiry.ts";
import {
  auditLog,
  conversationElicitations,
  conversations,
  taskRuns,
  tasks,
} from "../db/schema/index.ts";
import { db, useTaskRunQueue, workspace } from "../queue/handlers/task-run-turn-fixtures.ts";
import {
  at,
  daily,
  grant,
  hold,
  runs,
  scheduled,
  settle,
  sweep,
  taskAudit,
} from "./task-sweep-fixtures.ts";

useTaskRunQueue("task_sweep_question");

describe("a run that waits on a question never blocks its schedule for good", () => {
  test("an unconfirmed result does not block the next start, a waiting run does until its deadline", async () => {
    const w = await workspace();
    const task = await scheduled(w, daily);
    await grant(w, task);
    expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
    await settle(w, task, "result_ready");
    expect(await sweep(w, "2027-03-28T06:00:00.000Z")).toHaveLength(1);
    const [, second] = await runs(w, task);
    await db.insert(conversationElicitations).values({
      tenant_id: w.tenant_id,
      conversation_id: second?.conversation_id ?? "",
      tool_name: "ask_user_text",
      summary: "Which list?",
      input: { question: "Which list?" },
    });
    await settle(w, task, "waiting");
    expect(await sweep(w, "2027-03-28T09:59:00.000Z")).toEqual([]);
    expect((await runs(w, task))[1]).toMatchObject({
      state: "waiting",
      waiting_reason: "question",
    });
    expect(await sweep(w, "2027-03-29T06:00:00.000Z")).toEqual([]);
    expect((await hold(w, task))?.reason).toBe("previous_run_active");
    expect((await runs(w, task))[1]).toMatchObject({
      state: "failed",
      waiting_reason: null,
      failure_code: "deadline_exceeded",
    });
    expect(await sweep(w, "2027-03-29T06:01:00.000Z")).toHaveLength(1);
    expect(await runs(w, task)).toHaveLength(3);
    expect(await hold(w, task)).toEqual({ reason: null, since: null });
    expect((await taskAudit(w, task, "task.admission.changed")).map((row) => row.reason)).toEqual([
      "previous_run_active",
      null,
    ]);
    await settle(w, task, "completed");
  }, 180_000);

  test("a run stuck on an expired question ends after deploy and the schedule starts once again", async () => {
    const w = await workspace();
    const task = await scheduled(w, daily);
    await grant(w, task);
    expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
    const [stuck] = await runs(w, task);
    const conversation_id = stuck?.conversation_id ?? "";
    await db.insert(conversationElicitations).values({
      tenant_id: w.tenant_id,
      conversation_id,
      tool_name: "ask_user_confirm",
      summary: "Send the report?",
      input: { question: "Send the report?" },
      status: "timeout",
      updated_at: at("2027-03-27T07:20:00.000Z"),
    });
    await db
      .update(taskRuns)
      .set({ state: "waiting", waiting_reason: "question_expired" })
      .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, stuck?.id ?? "")));
    await db
      .update(tasks)
      .set({
        admission_hold_reason: "previous_run_active",
        admission_hold_since: at("2027-03-28T06:00:00.000Z"),
      })
      .where(and(eq(tasks.tenant_id, w.tenant_id), eq(tasks.id, task.id)));

    expect(await sweep(w, "2027-04-03T09:00:00.000Z")).toEqual([]);
    const [ended] = await runs(w, task);
    expect(ended).toMatchObject({
      state: "failed",
      waiting_reason: null,
      failure_code: "question_expired",
    });
    expect(ended?.ended_at).not.toBeNull();
    const failed = await db
      .select({ actor_type: auditLog.actor_type, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, w.tenant_id),
          eq(auditLog.resource_id, stuck?.id ?? ""),
          eq(auditLog.action, "task_run.failed"),
        ),
      );
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      actor_type: "system",
      metadata: { previous_state: "waiting", failure_code: "question_expired" },
    });

    expect(await sweep(w, "2027-04-03T09:01:00.000Z")).toHaveLength(1);
    expect((await runs(w, task)).map((run) => [run.trigger, run.state])).toEqual([
      ["cron", "failed"],
      ["cron", "running"],
    ]);
    expect(await hold(w, task)).toEqual({ reason: null, since: null });
    await settle(w, task, "completed");
    expect(await sweep(w, "2027-04-03T09:05:00.000Z")).toEqual([]);
    expect(await runs(w, task)).toHaveLength(2);
  }, 180_000);

  test("a question that expires while the run waits ends the run on the next sweep", async () => {
    const w = await workspace();
    const task = await scheduled(w, daily);
    await grant(w, task);
    expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
    const [run] = await runs(w, task);
    await db.insert(conversationElicitations).values({
      tenant_id: w.tenant_id,
      conversation_id: run?.conversation_id ?? "",
      tool_name: "ask_user_text",
      summary: "Which list?",
      input: { question: "Which list?" },
      expires_at: at("2026-01-01T00:00:00.000Z"),
    });
    await settle(w, task, "waiting");
    await db
      .update(conversations)
      .set({ status: "awaiting_input" })
      .where(
        and(
          eq(conversations.tenant_id, w.tenant_id),
          eq(conversations.id, run?.conversation_id ?? ""),
        ),
      );
    expect(await sweep(w, "2027-03-27T07:30:00.000Z")).toEqual([]);
    expect((await runs(w, task))[0]).toMatchObject({
      state: "waiting",
      waiting_reason: "question",
    });

    await expireDueElicitations({ expired_count: 0, completed_count: 0 }, "tick", db);
    expect(await sweep(w, "2027-03-27T07:31:00.000Z")).toEqual([]);
    expect((await runs(w, task))[0]).toMatchObject({
      state: "failed",
      failure_code: "question_expired",
    });
    expect(await sweep(w, "2027-03-28T06:00:00.000Z")).toHaveLength(1);
    await settle(w, task, "completed");
  }, 180_000);

  test("an answer after the old deadline continues the run; without one the next planned start ends it", async () => {
    const w = await workspace();
    const task = await scheduled(w, daily);
    await grant(w, task);
    expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
    const [run] = await runs(w, task);
    const conversation_id = run?.conversation_id ?? "";
    const [question] = await db
      .insert(conversationElicitations)
      .values({
        tenant_id: w.tenant_id,
        conversation_id,
        tool_name: "ask_user_text",
        summary: "Which list?",
        input: { question: "Which list?" },
      })
      .returning({ id: conversationElicitations.id });
    const ofRun = and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, run?.id ?? ""));
    const asked = { state: "waiting", waiting_reason: "question" } as const;
    const person_wait_since = at("2027-03-27T07:30:00.000Z");
    await db
      .update(taskRuns)
      .set({ ...asked, person_wait_since })
      .where(ofRun);

    expect(await sweep(w, "2027-03-27T20:00:00.000Z")).toEqual([]);
    expect((await runs(w, task))[0]).toMatchObject({ ...asked, person_wait_since });

    await db
      .update(conversationElicitations)
      .set({ status: "resolved" })
      .where(eq(conversationElicitations.id, question?.id ?? ""));
    expect(await sweep(w, "2027-03-27T20:30:00.000Z")).toEqual([run?.id ?? ""]);
    const [answered] = await runs(w, task);
    expect(answered).toMatchObject({ state: "running", person_wait_since: null });
    expect((answered?.deadline_at.getTime() ?? 0) - (run?.deadline_at.getTime() ?? 0)).toBe(
      13 * 60 * 60_000,
    );

    await db
      .update(conversationElicitations)
      .set({ status: "pending" })
      .where(eq(conversationElicitations.id, question?.id ?? ""));
    await db
      .update(taskRuns)
      .set({ ...asked, person_wait_since: at("2027-03-27T21:00:00.000Z") })
      .where(ofRun);
    expect(await sweep(w, "2027-03-28T05:59:00.000Z")).toEqual([]);
    expect((await runs(w, task))[0]?.state).toBe("waiting");
    expect(await sweep(w, "2027-03-28T06:00:00.000Z")).toEqual([]);
    expect((await runs(w, task))[0]).toMatchObject({
      state: "failed",
      failure_code: "question_expired",
      person_wait_since: null,
    });
    expect(await sweep(w, "2027-03-28T06:01:00.000Z")).toHaveLength(1);
    await settle(w, task, "completed");
  }, 180_000);
});
