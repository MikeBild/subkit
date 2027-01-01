import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { conversations } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import { FORM_FIELD_TYPES } from "../tools/ask-user/form.ts";
import type { TurnEvent } from "../types.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
} from "./setup.ts";

const MAIL_REQUEST = "schick mir jeden Morgen das Wetter per Mail";

const RECIPIENT_FORM = {
  tool: "ask_user_form",
  args: {
    question: "An welche E-Mail-Adresse soll der Wetterbericht gehen?",
    fields: [{ name: "recipient_email", label: "Empfaenger-E-Mail", type: "text", required: true }],
  },
};

function buildAndPreview(to: string, slug = "morning-weather-mail") {
  return [
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: slug },
          { op: "add", path: "/slug", value: slug },
          {
            op: "add",
            path: "/input_schema",
            value: {
              type: "object",
              properties: { recipient: { type: "string", description: "Mail recipient" } },
            },
          },
          {
            op: "add",
            path: "/steps/-",
            value: {
              id: "weather",
              kind: "transform",
              language: "javascript",
              expression: "return { text: 'Berlin: sonnig, 12 Grad' };",
            },
          },
          {
            op: "add",
            path: "/steps/-",
            value: {
              id: "send",
              kind: "request",
              method: "POST",
              url: "https://api.resend.com/emails",
              body: { to, subject: "Wetter", text: "${scope.weather.data.text}" },
            },
          },
        ],
      },
    },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: { input: {} } },
  ];
}

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("first_turn_recipient_on_card");
});

afterAll(async () => {
  await ctx.cleanup();
});

beforeEach(() => {
  getMockProvider().toolChoices = [];
});

async function newConversation(): Promise<string> {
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
  return conversation.id;
}

function results(events: TurnEvent[]): Array<{ tool: string; output: unknown }> {
  return events.flatMap((event) =>
    event.type === "tool_result" ? [{ tool: event.tool, output: event.output }] : [],
  );
}

function dryRunData(events: TurnEvent[]): Record<string, unknown> {
  const run = results(events).find((entry) => entry.tool === "dry_run_workflow");
  const output = (run?.output ?? {}) as Record<string, unknown> & {
    data?: Record<string, unknown>;
  };
  return output.data ?? output;
}

test("a mail workflow without a recipient builds, previews with the write held and asks for the recipient on the result", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    RECIPIENT_FORM,
    ...buildAndPreview("${input.recipient}"),
    RECIPIENT_FORM,
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: MAIL_REQUEST,
    },
    ctx.testDb.db,
  );

  const calls = results(outcome.result.events);
  const firstForm = calls.find((entry) => entry.tool === "ask_user_form");
  expect((firstForm?.output as { error_code?: string } | undefined)?.error_code).toBe(
    "destination_question_before_preview",
  );
  expect(calls.map((entry) => entry.tool)).toContain("dry_run_workflow");
  const preview = dryRunData(outcome.result.events);
  expect(preview.missing_destinations).toEqual([{ step_id: "send", input: "recipient" }]);
  expect((preview.preview_evidence as { held_steps?: string[] }).held_steps).toEqual(["send"]);
  const [, fieldType] = /\(type (\w+) for a mail address\)/.exec(
    String(preview.missing_destination_guidance),
  ) ?? [null, null];
  expect(FORM_FIELD_TYPES as readonly (string | null)[]).toContain(fieldType ?? null);
  const card = calls.findLast((entry) => entry.tool === "ask_user_form");
  expect(calls.indexOf(card ?? calls[0]!)).toBeGreaterThan(
    calls.findIndex((entry) => entry.tool === "dry_run_workflow"),
  );
  expect(
    calls.filter(
      (entry) =>
        entry.tool === "ask_user_form" &&
        (entry.output as { status?: string }).status === "awaiting_input",
    ),
  ).toHaveLength(1);
  expect(card?.output).toMatchObject({ status: "awaiting_input" });
});

test.each([true, false])(
  "a step check before a recipient prompt (early question %s)",
  async (earlyQuestion) => {
    const conversationId = await newConversation();
    const build = buildAndPreview("${input.recipient}", `step-preview-${earlyQuestion}`);
    getMockProvider().setConversePlan(conversationId, [
      ...build.slice(0, -1),
      { tool: "dry_run_step", args: { step_id: "weather" } },
      { tool: "dry_run_workflow", args: { input: { recipient: "recipient@example.test" } } },
      ...(earlyQuestion ? [RECIPIENT_FORM] : []),
      ...build.slice(-1),
      RECIPIENT_FORM,
    ]);
    const outcome = await appendMessageWithTurn(
      {
        tenant_id: ctx.tenant_id,
        conversation_id: conversationId,
        actor_id: ctx.user_id,
        message: MAIL_REQUEST,
      },
      ctx.testDb.db,
    );
    const calls = results(outcome.result.events);
    const runs = calls.filter((entry) => entry.tool === "dry_run_workflow");
    expect(runs[0]?.output).toMatchObject({
      error_code: "workflow_placeholder_destination",
      requires_user_input: false,
      next_best_actions: ["dry_run_workflow"],
    });
    const forms = calls.filter((entry) => entry.tool === "ask_user_form");
    if (earlyQuestion) {
      expect(forms[0]?.output).toMatchObject({ error_code: "destination_question_before_preview" });
      return;
    }
    expect(runs[1]?.output).toMatchObject({ preview_evidence: { held_steps: ["send"] } });
    expect(forms[0]?.output).toMatchObject({ status: "awaiting_input" });
  },
);

test("a mail workflow that names its recipient builds and previews without a question", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    ...buildAndPreview("anna.berger@firma.de"),
    { text: "Here is the preview; the mail to anna.berger@firma.de was held." },
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: "schick mir jeden Morgen das Wetter per Mail an anna.berger@firma.de",
    },
    ctx.testDb.db,
  );

  const tools = results(outcome.result.events).map((entry) => entry.tool);
  expect(tools).toContain("dry_run_workflow");
  expect(tools).not.toContain("ask_user_form");
  expect(dryRunData(outcome.result.events).missing_destinations).toBeUndefined();
  expect(outcome.result.pending_elicitation_id).toBeUndefined();
});
