import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { TOOL_ABSENCE_SAMPLES_DE } from "@shared/i18n/tool-absence-phrases.ts";
import { eq } from "drizzle-orm";
import { conversations, workflows, workflowVersions } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import type { TurnEvent } from "../types.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
  respondElicitationForTest,
} from "./setup.ts";

const nextUuid = createDeterministicUuidFactory(0x4c_0471);

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("agent_continuity");
});

afterAll(async () => {
  await ctx.cleanup();
});

beforeEach(() => {
  getMockProvider().toolChoices = [];
});

async function weatherWorkflow(): Promise<{ workflow_id: string; v2: string }> {
  const [wf] = await ctx.testDb.db
    .insert(workflows)
    .values({
      tenant_id: ctx.tenant_id,
      slug: `berlin-weather-${nextUuid().slice(0, 8)}`,
      name: "Berlin weather",
      lifecycle: "active",
    })
    .returning();
  if (!wf) throw new Error("workflow insert failed");
  const versions = await ctx.testDb.db
    .insert(workflowVersions)
    .values(
      [1, 2].map((version) => ({
        tenant_id: ctx.tenant_id,
        workflow_id: wf.id,
        version,
        dag: { name: "Berlin weather", slug: wf.slug, steps: [] },
      })),
    )
    .returning();
  const v2 = versions.find((row) => row.version === 2);
  if (!v2) throw new Error("version insert failed");
  await ctx.testDb.db
    .update(workflows)
    .set({ current_version_id: v2.id })
    .where(eq(workflows.id, wf.id));
  return { workflow_id: wf.id, v2: v2.id };
}

async function newConversation(target_workflow_id: string | null = null): Promise<string> {
  const [conversation] = await ctx.testDb.db
    .insert(conversations)
    .values({
      tenant_id: ctx.tenant_id,
      status: "active",
      owner_id: ctx.user_id,
      target_workflow_id,
      draft: createEmptyDraftDocument() as unknown as Record<string, unknown>,
    })
    .returning();
  if (!conversation) throw new Error("conversation insert failed");
  return conversation.id;
}

function toolsCalled(events: TurnEvent[]): string[] {
  return events.flatMap((event) => (event.type === "tool_result" ? [event.tool] : []));
}

function lastConverseSystem(): string {
  const call = getMockProvider()
    .calls.filter((entry) => entry.flow === "converse")
    .at(-1);
  return call?.system ?? "";
}

test("after an approval card resolves, the turn reads the authoritative workflow state", async () => {
  const { workflow_id, v2 } = await weatherWorkflow();
  const conversationId = await newConversation(workflow_id);
  getMockProvider().setConversePlan(conversationId, [
    {
      tool: "ask_user_confirm",
      args: { question: "Die alte Version 1 entfernen?", destructive: true },
    },
  ]);
  const asked = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: TOOL_ABSENCE_SAMPLES_DE.careForWorkflow,
    },
    ctx.testDb.db,
  );
  const elicitationId = asked.result.pending_elicitation_id;
  if (!elicitationId) throw new Error("the first turn did not ask");

  getMockProvider().setConversePlan(conversationId, [{ text: "Version 2 ist aktiv." }]);
  await respondElicitationForTest(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      elicitation_id: elicitationId,
      actor_id: ctx.user_id,
      output: { confirmed: true },
    },
    ctx.testDb.db,
  );

  const system = lastConverseSystem();
  expect(system).toContain("CURRENT WORKFLOW STATE");
  expect(system).toContain(`"active_version":{"id":"${v2}","version":2}`);
  expect(system).toContain('"latest_saved_is_active":true');
  expect(system).toContain("CARD RESOLVED: the person approved the open ask_user_confirm card");
});

test("a reply that calls an available capability unavailable is retried in the same turn", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    { text: TOOL_ABSENCE_SAMPLES_DE.runUnavailable },
    { tool: "list_workflows", args: {} },
    { text: TOOL_ABSENCE_SAMPLES_DE.runAfterAll },
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: "Was kannst du mit meinen Workflows machen?",
    },
    ctx.testDb.db,
  );

  expect(toolsCalled(outcome.result.events)).toContain("list_workflows");
  expect(lastConverseSystem()).toContain("run_workflow is in your tools this turn");
});
