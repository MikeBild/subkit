import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversations, conversationToolCalls } from "../../db/schema/index.ts";
import { LlmProviderError } from "../../llm/errors.ts";
import { advanceTaskRun } from "../../tasks/run-driver.ts";
import { enqueueTaskRunTurn } from "./task-run-turn.ts";
import {
  clearQueue,
  db,
  jobOf,
  ownedTask,
  runRow,
  startedRun,
  useTaskRunQueue,
  workQueuedTurn,
  workspace,
} from "./task-run-turn-fixtures.ts";

useTaskRunQueue("task_run_turn_outage");

async function freshRun() {
  const w = await workspace();
  const run = await startedRun(w, await ownedTask(w));
  await clearQueue();
  await enqueueTaskRunTurn(db, jobOf(w, run));
  return { w, run };
}

describe("a run whose AI provider is down", () => {
  test("a short provider outage sleeps with growing gaps and gives up after five more tries", async () => {
    const { w, run } = await freshRun();
    const outage = {
      runTurn: async (turn: { outage_retried?: boolean }) => {
        expect(turn.outage_retried).toBe(true);
        throw new LlmProviderError("other", "bad gateway", { upstream_status: 502 });
      },
    };
    const gaps: number[] = [];
    for (let round = 0; round < 5; round++) {
      const before = Date.now(); // allow-wall-clock: the wait is scheduled from the real clock
      expect(await workQueuedTurn(outage)).toBe(true);
      const slept = await runRow(w, run.id);
      expect(slept).toMatchObject({ state: "sleeping", sleep_reason: "provider_throttled" });
      gaps.push(Math.round(((slept.next_check_at?.getTime() ?? 0) - before) / 60_000));
      expect(
        await advanceTaskRun(db, {
          tenant_id: w.tenant_id,
          task_run_id: run.id,
          now: new Date((slept.next_check_at?.getTime() ?? 0) + 1),
        }),
      ).toBe("resumed");
    }
    expect(gaps).toEqual([1, 5, 15, 30, 60]);
    expect(await workQueuedTurn(outage)).toBe(true);
    expect(await runRow(w, run.id)).toMatchObject({ state: "failed", failure_code: "turn_failed" });
    const [conversation] = await db
      .select({ error: conversations.last_turn_error })
      .from(conversations)
      .where(eq(conversations.id, run.conversation_id));
    expect(conversation?.error).toMatchObject({ code: "llm_provider_unavailable" });
  }, 180_000);

  test("an outage after a write is not continued on its own, after a read it is", async () => {
    const metadata = { connector_slug: "crm", driver: "http" };
    const answered = { status: 200, metadata };
    const dropped = { error: { code: "connector_error", message: "socket closed" } };
    for (const [tool, input, output, state] of [
      ["call_connector", { method: "POST" }, answered, "failed"],
      ["call_connector", { method: "GET" }, answered, "sleeping"],
      ["call_connector", { method: "POST" }, dropped, "failed"],
      ["call_connector", { method: "GET" }, dropped, "sleeping"],
      ["probe_connector", { method: "POST" }, answered, "failed"],
      ["load_skill", { slug: "crm" }, {}, "sleeping"],
    ] as const) {
      const { w, run } = await freshRun();
      await workQueuedTurn({
        runTurn: async () => {
          await db.insert(conversationToolCalls).values({
            tenant_id: w.tenant_id,
            conversation_id: run.conversation_id,
            tool,
            input,
            output,
            outcome: "error" in output ? "error" : "ok",
          });
          throw new LlmProviderError("other", "bad gateway", { upstream_status: 502 });
        },
      });
      expect((await runRow(w, run.id)).state).toBe(state);
    }
  }, 180_000);
});
