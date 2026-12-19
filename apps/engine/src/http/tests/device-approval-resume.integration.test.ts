import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DeviceResult } from "@shared/device/protocol.ts";
import { and, eq } from "drizzle-orm";
import { createConversation } from "../../conversations/service/index.ts";
import {
  conversationElicitations,
  conversationToolCalls,
  deviceCommands,
  events,
} from "../../db/schema/index.ts";
import { conversationCommandId } from "../../devices/core/command-id.ts";
import { getMockProvider, resetMockProvider } from "../../llm/mock-provider.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import {
  call,
  enroll,
  harness,
  type Runner,
  setUpDeviceRunner,
  tearDownDeviceRunner,
} from "./device-runner-fixtures.ts";
import { browserSessionHeaders } from "./setup.ts";

let runner: Runner;
let session: Record<string, string>;
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  resetMockProvider();
  await setUpDeviceRunner("device_approval_resume");
  runner = await enroll("MacBook (Anna)");
  const beat = await call(runner, "POST", "/v1/device-runner/heartbeat", {
    runner_version: "11.4.0",
    os: "darwin",
    capabilities: ["files", "browser"],
    personal: ["files", "browser"],
    permissions: {},
    allowances_digest: "x",
    generation: 0,
  });
  expect(beat.status).toBeLessThan(300);
  session = await browserSessionHeaders(harness.server, harness.server.userId);
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  await tearDownDeviceRunner();
}, 30_000);

async function toolCall(conversation_id: string, tool: string) {
  return await waitFor(
    async () => {
      const rows = await harness.server.db
        .select()
        .from(conversationToolCalls)
        .where(
          and(
            eq(conversationToolCalls.conversation_id, conversation_id),
            eq(conversationToolCalls.tool, tool),
          ),
        );
      return rows.at(-1);
    },
    { label: `${tool} call`, sleepMs: 20 },
  );
}

async function answer(conversation_id: string, tool: string, result: DeviceResult) {
  const row = await toolCall(conversation_id, tool);
  const command_id = conversationCommandId({
    owner_kind: "conversation",
    owner_id: conversation_id,
    tool_call_id: row.id,
  });
  await waitFor(
    async () => {
      const [command] = await harness.server.db
        .select({ state: deviceCommands.state })
        .from(deviceCommands)
        .where(
          and(
            eq(deviceCommands.tenant_id, harness.server.tenantId),
            eq(deviceCommands.id, command_id),
          ),
        );
      return command?.state === "pending";
    },
    { label: `${tool} pending on the device`, sleepMs: 20 },
  );
  await call(runner, "POST", `/v1/device-runner/commands/${command_id}/claim`, {});
  await call(runner, "POST", `/v1/device-runner/commands/${command_id}/result`, result);
}

async function askedToTrash() {
  const { conversation } = await createConversation(
    { tenant_id: harness.server.tenantId, actor_id: harness.server.userId },
    harness.server.db,
  );
  getMockProvider().setConversePlan(conversation.id, [
    { tool: "files_trash", args: { path: "/Users/anna/Downloads/old.zip" } },
    { tool: "files_list", args: { path: "/Users/anna/Downloads" } },
    { text: "Done." },
  ]);
  const sent = await fetch(
    `${harness.server.baseUrl}/v1/conversations/${conversation.id}/messages`,
    {
      method: "POST",
      headers: { ...session, "x-subkit-client": "cockpit" },
      body: JSON.stringify({ message: "Tidy /Users/anna/Downloads" }),
    },
  );
  expect(sent.status).toBe(200);
  await sent.text();
  const asked = await toolCall(conversation.id, "files_trash");
  const [elicitation] = await harness.server.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.tool_call_id, asked.id));
  if (!elicitation) throw new Error("no confirmation card");
  return { conversation_id: conversation.id, elicitation, tool_call_id: asked.id };
}

async function sessionEnds(conversation_id: string): Promise<number> {
  const rows = await harness.server.db
    .select({ payload: events.payload })
    .from(events)
    .where(
      and(eq(events.tenant_id, harness.server.tenantId), eq(events.type, "device.session_ended")),
    );
  return rows.filter(
    ({ payload }) => (payload as { conversation_id?: string }).conversation_id === conversation_id,
  ).length;
}

type Asked = Awaited<ReturnType<typeof askedToTrash>>;

const ROUTES: Record<string, (asked: Asked) => { path: string; body: unknown }> = {
  elicitation: ({ conversation_id, elicitation }) => ({
    path: `/v1/conversations/${conversation_id}/elicitations/${elicitation.id}/respond`,
    body: { output: { confirmed: true } },
  }),
  "tool call": ({ conversation_id, tool_call_id }) => ({
    path: `/v1/conversations/${conversation_id}/tool-calls/${tool_call_id}/respond`,
    body: { output: { confirmed: true } },
  }),
  card: ({ conversation_id, elicitation }) => ({
    path: `/v1/conversations/${conversation_id}/cards/${elicitation.id}/act`,
    body: { action: "answer", output: { confirmed: true } },
  }),
};

describe("an approved device step keeps the device tools in the same turn", () => {
  for (const [route, request] of Object.entries(ROUTES))
    for (const accept of ["application/json", "text/event-stream"])
      test(`${route}, ${accept}`, async () => {
        const asked = await askedToTrash();
        expect(await sessionEnds(asked.conversation_id)).toBe(0);
        const { path, body } = request(asked);
        const responding = fetch(`${harness.server.baseUrl}${path}`, {
          method: "POST",
          headers: { ...session, "x-subkit-client": "cockpit", accept },
          body: JSON.stringify(body),
        });
        await answer(asked.conversation_id, "files_trash", {
          status: "done",
          output: { items: [{ index: 0, status: "done" }] },
          evidence: {},
        });
        await answer(asked.conversation_id, "files_list", {
          status: "done",
          output: { entries: [{ name: "a.pdf" }] },
          evidence: {},
        });
        const response = await responding;
        expect(response.status).toBe(200);
        await response.text();
        expect((await toolCall(asked.conversation_id, "files_list")).outcome).toBe("ok");
        await waitFor(async () => (await sessionEnds(asked.conversation_id)) === 1, {
          label: "the device session ends with the turn",
          sleepMs: 20,
        });
      }, 60_000);

  test("without the Cockpit header the resumed turn gets no device tools", async () => {
    const asked = await askedToTrash();
    const { path, body } = ROUTES.elicitation?.(asked) ?? { path: "", body: null };
    const responding = fetch(`${harness.server.baseUrl}${path}`, {
      method: "POST",
      headers: session,
      body: JSON.stringify(body),
    });
    await answer(asked.conversation_id, "files_trash", {
      status: "done",
      output: { items: [{ index: 0, status: "done" }] },
      evidence: {},
    });
    await (await responding).text();
    const reads = await harness.server.db
      .select()
      .from(deviceCommands)
      .where(
        and(
          eq(deviceCommands.conversation_id, asked.conversation_id),
          eq(deviceCommands.kind, "files.list"),
        ),
      );
    expect(reads).toHaveLength(0);
  }, 60_000);
});
