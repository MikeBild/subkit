import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  conversationElicitations,
  conversationToolCalls,
  taskRuns,
} from "../../db/schema/index.ts";
import {
  clearQueue,
  db,
  ownedTask,
  queuedJobs,
  runRow,
  startedRun,
  useTaskRunQueue,
  workspace,
} from "../../queue/handlers/task-run-turn-fixtures.ts";
import { continueTaskRunOfConversation } from "../../tasks/run-driver.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { expireDueElicitations } from "../elicitation-expiry.ts";
import { requestHandover } from "../persistence/handover.ts";

useTaskRunQueue("handover-run");

const DEVICE = "d1000000-0000-4000-8000-0000000000e7";

describe("a task run that waits for the person", () => {
  test("ends the wait before its own time limit, names it and goes on", async () => {
    const w = await workspace();
    const run = await startedRun(w, await ownedTask(w));
    await clearQueue();
    const [call] = await db
      .insert(conversationToolCalls)
      .values({
        tenant_id: w.tenant_id,
        conversation_id: run.conversation_id,
        tool: "browser_handover",
        input: { reason: "Sign in" },
        output: null,
      })
      .returning({ id: conversationToolCalls.id });
    if (!call) throw new Error("tool call fixture missing");
    const requested_at = new Date("2026-01-05T09:00:00.000Z");
    await db
      .update(taskRuns)
      .set({ deadline_at: new Date("2026-01-05T10:00:00.000Z") })
      .where(eq(taskRuns.id, run.id));
    const asked = await requestHandover(db, {
      tenant_id: w.tenant_id,
      conversation_id: run.conversation_id,
      tool_call_id: call.id,
      parent_message_id: null,
      actor_id: w.owner.id,
      card: { device_id: DEVICE, capability: "browser", reason: "Sign in", website: null },
      pending: {
        tool: "browser_handover",
        device_id: DEVICE,
        command_id: "c".repeat(64),
        kind: "browser.handover",
        args: { reason: "Sign in" },
        owner: { kind: "task_run", id: run.id },
        source: { kind: "task_run", owner_id: w.owner.id, started_by: w.owner.id },
        ref: null,
        element: null,
        partition: null,
        filled: [],
      } as unknown as Parameters<typeof requestHandover>[1]["pending"],
      locale: "en",
      requested_at,
    });
    if (!asked.ok) throw new Error(asked.reason);
    const [card] = await db
      .select({ expires_at: conversationElicitations.expires_at })
      .from(conversationElicitations)
      .where(eq(conversationElicitations.id, asked.elicitation_id));
    expect(card?.expires_at).toEqual(new Date("2026-01-05T09:55:00.000Z"));
    await db
      .update(taskRuns)
      .set({
        state: "waiting",
        waiting_reason: "question",
        deadline_at: new Date(getTestNow() + 300_000),
      })
      .where(eq(taskRuns.id, run.id));

    await expireDueElicitations({ expired_count: 0, completed_count: 0 }, "handover-run-tick", db, {
      continue_after_local: async (p) => {
        await continueTaskRunOfConversation(db, { ...p, now: new Date(getTestNow()) });
      },
    });

    const [settled] = await db
      .select({ output: conversationToolCalls.output })
      .from(conversationToolCalls)
      .where(eq(conversationToolCalls.id, call.id));
    expect(settled?.output).toMatchObject({ reason: "handover_time_limit" });
    expect(JSON.stringify(settled?.output)).toContain("time limit");
    expect(JSON.stringify(settled?.output)).not.toContain("device_stopped");
    expect((await runRow(w, run.id)).state).toBe("running");
    expect(await queuedJobs(run.id)).toHaveLength(1);
  });
});
