import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { conversationToolCalls, users } from "../../db/schema/index.ts";
import {
  type ConverseMockStep,
  getMockProvider,
  resetMockProvider,
} from "../../llm/mock-provider.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

const TASK_PROMPT = "please save a task that plans the delivery route";

interface StreamEvent {
  readonly type: string;
  readonly call_id?: string;
  readonly tool?: string;
  readonly output?: { readonly error_code?: string; readonly message?: string };
  readonly elicitation_id?: string;
}

let srv: HttpTestServer;
let headers: Record<string, string>;
let owner_id: string;
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  srv = await createHttpTestServer("conv-save-task-chat");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  const [owner] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: "owner@save-task-chat.test.local",
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!owner) throw new Error("user fixture missing");
  owner_id = owner.id;
  headers = { ...(await browserSessionHeaders(srv, owner.id)), "x-subkit-client": "cockpit" };
}, 120_000);

beforeEach(() => resetMockProvider());

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  await srv.cleanup();
}, 60_000);

async function send(message: string, plan?: ConverseMockStep[]) {
  const created = await createConversation({ tenant_id: srv.tenantId, actor_id: owner_id }, srv.db);
  const conversation_id = created.conversation.id;
  if (plan) getMockProvider().setConversePlan(conversation_id, plan);
  const res = await fetch(`${srv.baseUrl}/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    headers: { ...headers, accept: "text/event-stream" },
    body: JSON.stringify({ message }),
  });
  expect(res.status).toBe(200);
  const events = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)) as StreamEvent);
  return { conversation_id, events };
}

const callsOf = (conversation_id: string) =>
  srv.db
    .select()
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id));

async function tasksFrom(conversation_id: string): Promise<{ name: string }[]> {
  const listed = await fetch(`${srv.baseUrl}/v1/tasks?source_conversation_id=${conversation_id}`, {
    headers,
  });
  return ((await listed.json()) as { items: { name: string }[] }).items;
}

describe("a task the person asks for in a normal Cockpit chat", () => {
  test("bug #1826: the request reaches save_task, asks once and saves one task for this chat", async () => {
    const { conversation_id, events } = await send(TASK_PROMPT);
    const offered = getMockProvider().toolPalettes[0]?.map((tool) => tool.name) ?? [];
    expect(offered).toContain("save_task");
    expect(offered.length).toBeLessThanOrEqual(128);
    const card = events.find((event) => event.type === "elicit_request");
    expect(card?.elicitation_id).toBeString();
    expect((await callsOf(conversation_id)).map((call) => call.tool)).toEqual(["save_task"]);
    expect(await tasksFrom(conversation_id)).toEqual([]);
    const answered = await fetch(
      `${srv.baseUrl}/v1/conversations/${conversation_id}/elicitations/${card?.elicitation_id}/respond`,
      { method: "POST", headers, body: JSON.stringify({ output: { confirmed: true } }) },
    );
    expect(answered.status).toBe(200);
    await answered.text();
    expect(await tasksFrom(conversation_id)).toMatchObject([{ name: "Delivery route" }]);
  }, 120_000);
});

describe("a tool call that is rejected before it runs", () => {
  const rejected = [
    {
      name: "a tool this step does not offer",
      step: { tool: "save_everything", args: { password: "hunter2" } },
      error_code: "tool_not_offered",
      next_best_actions: ["search_available_tools"],
    },
    {
      name: "arguments the tool does not accept",
      step: { tool: "find_task", args: { query: { password: "hunter2" } } },
      error_code: "tool_input_rejected",
      next_best_actions: ["find_task"],
    },
    {
      name: "a task without a usable name",
      step: { tool: "save_task", args: { name: { password: "hunter2" } } },
      error_code: "tool_input_rejected",
      next_best_actions: ["save_task"],
    },
  ] as const;

  for (const { name, step, error_code, next_best_actions } of rejected)
    test(`bug #1826: ${name} is shown as a failed step, live and after a reload`, async () => {
      const { conversation_id, events } = await send("please help me", [
        { tool: step.tool, args: step.args },
        { text: "Everything is done." },
      ]);
      const started = events.find((event) => event.type === "tool_call_start");
      expect(started?.tool).toBe(step.tool);
      const result = events.find((event) => event.type === "tool_result");
      expect(result?.call_id).toBe(started?.call_id as string);
      expect(result?.output?.error_code).toBe(error_code);
      expect(result?.output?.message).toContain(step.tool);
      const stored = await callsOf(conversation_id);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        tool: step.tool,
        outcome: "error",
        output: { error_code, next_best_actions },
      });
      expect(await tasksFrom(conversation_id)).toEqual([]);
      expect(stored[0]?.parent_message_id).not.toBeNull();
      expect(JSON.stringify([stored, events])).not.toContain("hunter2");
    }, 120_000);

  test("a tool name no provider accepts is stored so that the chat can go on", async () => {
    const { conversation_id } = await send("please help me", [
      { tool: "functions.save task", args: {} },
      { text: "Everything is done." },
    ]);
    expect((await callsOf(conversation_id)).map((call) => call.tool)).toEqual([
      "functions_save_task",
    ]);
  }, 120_000);
});
