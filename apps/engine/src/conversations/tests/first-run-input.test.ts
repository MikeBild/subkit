import { afterAll, beforeAll, expect, test } from "bun:test";
import { conversations } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import { loadDraft } from "../draft.ts";
import { reviewedRunInput } from "../persistence/workflow-review-run.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
} from "./setup.ts";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("first_run_input");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function previewedRunInput(slug: string, input_schema: Record<string, unknown> | null) {
  const [conversation] = await ctx.testDb.db
    .insert(conversations)
    .values({
      tenant_id: ctx.tenant_id,
      status: "active",
      owner_id: ctx.user_id,
      draft: createEmptyDraftDocument() as unknown as Record<string, unknown>,
    })
    .returning();
  if (!conversation) throw new Error("conversation insert failed");
  getMockProvider().setConversePlan(conversation.id, [
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: slug },
          { op: "add", path: "/slug", value: slug },
          ...(input_schema ? [{ op: "add", path: "/input_schema", value: input_schema }] : []),
          {
            op: "add",
            path: "/steps/-",
            value: {
              id: "result",
              kind: "transform",
              language: "javascript",
              expression: "return { ok: true };",
            },
          },
        ],
      },
    },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: {} },
    { text: "The trial run succeeded." },
  ]);
  await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversation.id,
      actor_id: ctx.user_id,
      message: "Create a daily workflow that returns ok.",
    },
    ctx.testDb.db,
  );
  return reviewedRunInput(await loadDraft(ctx.tenant_id, conversation.id, ctx.testDb.db))?.value;
}

test("bug #1793: the first run gets the object the trial run used when the draft declares an object input", async () => {
  expect(await previewedRunInput("with-schema", { type: "object", properties: {} })).toEqual({});
});

test("the first run of a draft without an input schema keeps no input", async () => {
  expect(await previewedRunInput("without-schema", null)).toBeNull();
});
