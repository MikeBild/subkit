import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getSolutionRecipe } from "../../connectors/solutions.ts";
import { connectors, conversations } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
} from "./setup.ts";

const WATCH_REQUEST =
  "Create a workflow: daily at 08:00 search the web for used Hymer ML-T 570 vehicles and email me the links.";

const RECIPIENT_FORM = {
  tool: "ask_user_form",
  args: {
    question: "Which email address should I send the new hits to?",
    fields: [{ name: "recipient", label: "Email address", type: "text", required: true }],
  },
};

let ctx: ConversationTestCtx;
let gmailId: string;

beforeAll(async () => {
  ctx = await createConversationTestCtx("web_watcher_missing_recipient");
  const [connector] = await ctx.testDb.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenant_id,
      slug: "gmail",
      display_name: "Gmail",
      driver: "http",
      environment: "prod",
      auth_type: "none",
      base_url: "https://gmail.googleapis.com/gmail/v1",
      template_slug: "google-gmail",
    })
    .returning();
  if (!connector) throw new Error("connector insert failed");
  gmailId = connector.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

beforeEach(() => {
  getMockProvider().toolChoices = [];
});

function watcherWithoutRecipient() {
  const recipe = getSolutionRecipe("web-watcher-to-email");
  if (!recipe) throw new Error("web-watcher-to-email missing");
  const placeholder = recipe.required_connectors[0]?.placeholder ?? "missing";
  const { steps } = JSON.parse(
    JSON.stringify(recipe.workflow)
      .replaceAll(placeholder, gmailId)
      .replaceAll("'watcher@example.com'", "input.input.recipient"),
  ) as { steps: Array<Record<string, unknown>> };
  return steps.map(({ report_delivery: _open, ...step }) => step);
}

test("bug #1793: a watcher whose transform reads the missing recipient asks for it once before the preview", async () => {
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
    RECIPIENT_FORM,
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: "hymer-watcher" },
          { op: "add", path: "/slug", value: "hymer-watcher" },
          {
            op: "add",
            path: "/input_schema",
            value: {
              type: "object",
              properties: { recipient: { type: "string", format: "email" } },
              required: ["recipient"],
            },
          },
          ...watcherWithoutRecipient().map((value) => ({ op: "add", path: "/steps/-", value })),
        ],
      },
    },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: {} },
    RECIPIENT_FORM,
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversation.id,
      actor_id: ctx.user_id,
      message: WATCH_REQUEST,
    },
    ctx.testDb.db,
  );
  const calls = outcome.result.events.flatMap((event) =>
    event.type === "tool_result" ? [{ tool: event.tool, output: event.output }] : [],
  );

  expect(calls.map((entry) => entry.tool)).toEqual([
    "ask_user_form",
    "edit_workflow_patch",
    "inspect_workflow_draft",
    "validate_draft",
    "dry_run_workflow",
    "ask_user_form",
  ]);
  expect(calls[0]?.output).toMatchObject({ error_code: "destination_question_before_preview" });
  expect(calls[4]?.output).toMatchObject({
    error_code: "input_schema_violation",
    requires_user_input: true,
    next_best_actions: ["ask_user_form"],
  });
  expect(calls[5]?.output).toMatchObject({ status: "awaiting_input" });
  expect(outcome.result.pending_elicitation_id).toBeDefined();
});
