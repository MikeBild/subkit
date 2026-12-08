import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { conversationToolCalls, taskRuns, tasks } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
} from "./setup.ts";
import { createRunConversation, principalOf, toolCalls } from "./task-run-fixtures.ts";

const FINGERPRINT = "f".repeat(64);
const TRACE = "a".repeat(32);

let ctx: ConversationTestCtx;
let owner: ResolvedPrincipal;

beforeAll(async () => {
  ctx = await createConversationTestCtx("workflow_from_task_run", { ask_before_writing: false });
  owner = principalOf(ctx, ctx.user_id, "admin");
}, 120_000);

afterAll(async () => {
  await ctx.cleanup();
}, 60_000);

async function seedCompletedRun(): Promise<{ task_id: string; run_id: string }> {
  const db = ctx.testDb.db;
  const [task] = await db
    .insert(tasks)
    .values({
      tenant_id: ctx.tenant_id,
      name: "Daily research report",
      owner_id: owner.id,
      goal: "Summarize the research notes every morning.",
      done_when: "The summary was mailed.",
      plan: {},
      bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
      environment: "dev",
      fingerprint: FINGERPRINT,
      locale: "de",
    })
    .returning({ id: tasks.id });
  if (!task) throw new Error("task fixture missing");
  const conversation_id = await createRunConversation(ctx, owner.id, null);
  const at = (second: number) => new Date(Date.UTC(2026, 11, 7, 8, 0, second));
  await db.insert(conversationToolCalls).values([
    {
      tenant_id: ctx.tenant_id,
      conversation_id,
      tool: "inspect_playbook",
      input: {},
      outcome: "ok",
      created_at: at(1),
    },
    {
      tenant_id: ctx.tenant_id,
      conversation_id,
      tool: "call_connector",
      input: { connector: "research-notes", operation: "list_notes", args: { since: "yesterday" } },
      outcome: "ok",
      created_at: at(2),
    },
    {
      tenant_id: ctx.tenant_id,
      conversation_id,
      tool: "wf_mail-summary",
      input: { to: "owner@example.test" },
      outcome: "ok",
      created_at: at(3),
    },
  ]);
  const [run] = await db
    .insert(taskRuns)
    .values({
      tenant_id: ctx.tenant_id,
      task_id: task.id,
      task_revision: 1,
      fingerprint: FINGERPRINT,
      conversation_id,
      trigger: "manual",
      started_by: owner.id,
      state: "completed",
      deadline_at: at(59),
      trace_id: TRACE,
      completed_at: at(4),
      completed_by: owner.id,
      ended_at: at(4),
    })
    .returning({ id: taskRuns.id });
  if (!run) throw new Error("task run fixture missing");
  return { task_id: task.id, run_id: run.id };
}

describe("building a workflow from a task run in chat", () => {
  test("the turn offers get_task_run and it returns the run's recorded steps", async () => {
    const { task_id, run_id } = await seedCompletedRun();
    const conversation_id = await createRunConversation(ctx, owner.id, null);
    const mock = getMockProvider();
    const firstCall = mock.toolPalettes.length;
    mock.setConversePlan(conversation_id, [
      { tool: "get_task_run", args: { id: run_id } },
      { text: "The run read its notes and mailed a summary." },
    ]);
    await appendMessageWithTurn(
      {
        tenant_id: ctx.tenant_id,
        conversation_id,
        actor_id: owner.id,
        principal: owner,
        message: `Baue aus der Aufgabe \u201eDaily research report\u201c einen Workflow. Nimm ihren abgeschlossenen Run ${run_id} vom 07.12.2026, 08:00 \u0075nd f\u00fchre dieselben Schritte als feste Schritte aus.`,
      },
      ctx.testDb.db,
    );

    const offered = (mock.toolPalettes[firstCall] ?? []).map((tool) => tool.name);
    expect(offered).toContain("get_task_run");
    expect(mock.toolChoices[firstCall]?.toolName).not.toBe("run_workflow");

    const calls = await toolCalls(ctx, conversation_id);
    expect(calls.map((call) => call.tool)).toContain("get_task_run");
    const read = calls.find((call) => call.tool === "get_task_run");
    expect(read?.outcome).toBe("ok");
    const output = read?.output as {
      run?: { task_id?: string; steps?: Array<Record<string, unknown>> };
    };
    expect(output.run?.task_id).toBe(task_id);
    expect(
      output.run?.steps?.map(({ tool, workflow_slug, input, outcome }) => ({
        tool,
        workflow_slug,
        input,
        outcome,
      })),
    ).toEqual([
      {
        tool: "call_connector",
        workflow_slug: null,
        input: {
          connector: "research-notes",
          operation: "list_notes",
          args: { since: "yesterday" },
        },
        outcome: "ok",
      },
      {
        tool: "wf_mail-summary",
        workflow_slug: "mail-summary",
        input: { to: "owner@example.test" },
        outcome: "ok",
      },
    ]);
  }, 120_000);

  test("inspect_execution with a task run id points to get_task_run", async () => {
    const { run_id } = await seedCompletedRun();
    const conversation_id = await createRunConversation(ctx, owner.id, null);
    getMockProvider().setConversePlan(conversation_id, [
      { tool: "inspect_execution", args: { execution_id: run_id } },
      { text: "That id is a task run." },
    ]);
    await appendMessageWithTurn(
      {
        tenant_id: ctx.tenant_id,
        conversation_id,
        actor_id: owner.id,
        principal: owner,
        message: `Was ist in ${run_id} passiert?`,
      },
      ctx.testDb.db,
    );
    const inspected = (await toolCalls(ctx, conversation_id)).find(
      (call) => call.tool === "inspect_execution",
    );
    expect(inspected?.outcome).not.toBe("ok");
    const output = inspected?.output;
    expect(JSON.stringify(output)).toContain("task_run_not_execution");
    expect(JSON.stringify(output)).toContain("get_task_run");
  }, 120_000);
});
