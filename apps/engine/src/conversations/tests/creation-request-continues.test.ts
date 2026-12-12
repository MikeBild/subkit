import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { conversations } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import type { TurnEvent } from "../types.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
  respondElicitationForTest,
} from "./setup.ts";

const WEATHER_REQUEST =
  "schreibe mir einen workflow der mir das wetter von morgen in berlin ausgibt";

const SOURCE_QUESTION = {
  tool: "ask_user_choice",
  args: {
    question: "Welche Wetter-Datenquelle soll der Workflow verwenden?",
    options: [
      { value: "open-meteo", label: "Open-Meteo (empfohlen)" },
      { value: "other", label: "Andere Quelle" },
    ],
  },
};

const BUILD_AND_PREVIEW = [
  {
    tool: "edit_workflow_patch",
    args: {
      patches: [
        { op: "replace", path: "/name", value: "berlin-weather" },
        { op: "add", path: "/slug", value: "berlin-weather" },
        {
          op: "add",
          path: "/steps/-",
          value: {
            id: "forecast",
            kind: "transform",
            language: "javascript",
            expression: "return { city: 'Berlin', day: input.input.day ?? 'tomorrow' };",
          },
        },
      ],
    },
  },
  { tool: "inspect_workflow_draft", args: {} },
  { tool: "validate_draft", args: {} },
  { tool: "dry_run_workflow", args: { input: { day: "tomorrow" } } },
  { text: "Hier ist die Vorschau mit dem Wetter." },
];

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("creation_request_continues");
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

function toolsCalled(events: TurnEvent[]): string[] {
  return events.flatMap((event) => (event.type === "tool_result" ? [event.tool] : []));
}

test("an answered question continues the workflow request to a preview in the same turn", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [SOURCE_QUESTION]);
  const asked = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: WEATHER_REQUEST,
    },
    ctx.testDb.db,
  );
  const elicitationId = asked.result.pending_elicitation_id;
  if (!elicitationId) throw new Error("the first turn did not ask");

  getMockProvider().setConversePlan(conversationId, [
    { text: "Open-Meteo ist als Datenquelle festgelegt." },
    ...BUILD_AND_PREVIEW,
  ]);
  getMockProvider().toolChoices = [];
  const answered = await respondElicitationForTest(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      elicitation_id: elicitationId,
      actor_id: ctx.user_id,
      output: { value: "open-meteo" },
    },
    ctx.testDb.db,
  );

  expect(toolsCalled(answered.result.events)).toContain("dry_run_workflow");
  expect(getMockProvider().toolChoices[0]).toEqual({ type: "required" });
});

test("a workflow request that ends on prose continues once to a preview", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    { text: "Ich baue dir den Wetter-Workflow." },
    ...BUILD_AND_PREVIEW,
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: WEATHER_REQUEST,
    },
    ctx.testDb.db,
  );

  expect(toolsCalled(outcome.result.events)).toContain("dry_run_workflow");
});

test("a workflow request that asks a blocker question is not continued", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [SOURCE_QUESTION, ...BUILD_AND_PREVIEW]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: WEATHER_REQUEST,
    },
    ctx.testDb.db,
  );

  expect(outcome.result.pending_elicitation_id).toBeDefined();
  expect(toolsCalled(outcome.result.events)).not.toContain("dry_run_workflow");
});

test("an agent request that ends on prose continues once to a trial and the stored agent", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    { text: "Ich baue dir den Wetter-Agenten." },
    ...BUILD_AND_PREVIEW.slice(0, -1),
    {
      tool: "save_task",
      args: {
        name: "Berlin-Wetter am Morgen",
        goal: "Meldet jeden Morgen das Wetter in Berlin.",
        done_when: "Die Wettermeldung des Tages liegt vor.",
        schedule_cron: "0 7 * * *",
        schedule_timezone: "Europe/Berlin",
      },
    },
    { text: "Hier ist die Probe des Agenten." },
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: "erstelle mir einen Agenten, der jeden Morgen das Wetter in Berlin meldet",
    },
    ctx.testDb.db,
  );

  const tools = toolsCalled(outcome.result.events);
  expect(tools).toContain("dry_run_workflow");
  expect(tools).toContain("save_task");
});

test("a choice with a recommended option is not asked during a creation: the recommendation applies", async () => {
  const conversationId = await newConversation();
  getMockProvider().setConversePlan(conversationId, [
    { ...SOURCE_QUESTION, args: { ...SOURCE_QUESTION.args, default: "open-meteo" } },
    ...BUILD_AND_PREVIEW,
  ]);
  const outcome = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: WEATHER_REQUEST,
    },
    ctx.testDb.db,
  );

  expect(outcome.result.pending_elicitation_id).toBeFalsy();
  expect(toolsCalled(outcome.result.events)).toContain("dry_run_workflow");
});
