import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, desc, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../../auth/types.ts";
import {
  conversationElicitations,
  conversations,
  conversationToolCalls,
  deviceCommands,
  events,
  roles,
  users,
} from "../../../db/schema/index.ts";
import { HandoverForbiddenError } from "../../../devices/index.ts";
import {
  call,
  enroll,
  harness,
  type Runner,
  setUpDeviceRunner,
  tearDownDeviceRunner,
} from "../../../http/tests/device-runner-fixtures.ts";
import { browserSessionHeaders } from "../../../http/tests/setup.ts";
import { getMockProvider, resetMockProvider } from "../../../llm/mock-provider.ts";
import { waitingHandovers } from "../../../operator/device-attention.ts";
import { testEnv } from "../../../test-helpers/determinism/env.ts";
import { waitFor } from "../../../test-helpers/determinism/wait.ts";
import { makeToolCtx, seedConversation } from "../../../test-helpers/seed.ts";
import { deviceToolSpec } from "../../core/device-tools/catalog.ts";
import { recordDeviceStep } from "../../device-tool-store.ts";
import { expireDueElicitations } from "../../elicitation-expiry.ts";
import { loadCoverEvidence } from "../../instruction-cover/evidence.ts";
import { appendMessage, insertToolCall } from "../../persistence/index.ts";
import { pendingPrompt } from "../../resume.ts";
import { appendUserMessage } from "../../service/append.ts";
import { PendingElicitationBlockedError } from "../../service/shared.ts";
import { respondElicitationForTest } from "../../tests/setup.ts";
import { executeDeviceTool } from "./run.ts";

const originalMasterKey = testEnv.MASTER_KEY;
const WEBSITE = "https://shop.example.com";
const REASON = "Please sign in to shop.example.";
let runner: Runner;
let session: Record<string, string>;
let stranger: string;

const LIVE_NOW = () => new Date(); // allow-wall-clock: the engine compares card times with the live clock

beforeAll(async () => {
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  testEnv.LLM_PROVIDER = "mock";
  resetMockProvider();
  await setUpDeviceRunner("device_handover");
  runner = await enroll("MacBook (Anna)");
  await beat();
  session = {
    ...(await browserSessionHeaders(harness.server, harness.server.userId)),
    "x-subkit-client": "cockpit",
  };
  const [role] = await harness.server.db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.name, "admin"))
    .limit(1);
  const [other] = await harness.server.db
    .insert(users)
    .values({
      tenant_id: harness.server.tenantId,
      email: "stranger@handover.test",
      role_id: role?.id ?? "",
    })
    .returning({ id: users.id });
  stranger = other?.id ?? "";
}, 120_000);

afterAll(async () => {
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  await tearDownDeviceRunner();
}, 30_000);

async function beat() {
  const response = await call(runner, "POST", "/v1/device-runner/heartbeat", {
    runner_version: "11.4.0",
    os: "darwin",
    capabilities: ["files", "browser", "computer"],
    personal: ["files", "browser", "computer"],
    permissions: { accessibility: true, screen: true },
    allowances_digest: "x",
    generation: 0,
  });
  expect(response.status).toBeLessThan(300);
}

function person(id = harness.server.userId): ResolvedPrincipal {
  return {
    provider: "browser_session",
    kind: "user",
    id,
    tenant_id: harness.server.tenantId,
    roles: ["admin"],
    auth_source: { kind: "browser_session", session_id: "session-handover" },
  };
}

async function chat() {
  const conversation = await seedConversation(harness.server.db, {
    tenant_id: harness.server.tenantId,
    owner_id: harness.server.userId,
  });
  await appendMessage(harness.server.db, harness.server.tenantId, conversation.id, "user", {
    text: "Find the cheapest offer on https://shop.example.com",
  });
  return conversation.id;
}

async function tool(conversation_id: string, name: string, input: Record<string, unknown>) {
  const db = harness.server.db;
  const tool_call_id = await insertToolCall(db, {
    tenant_id: harness.server.tenantId,
    conversation_id,
    tool: name,
    input,
    approval_required: false,
  });
  const spec = deviceToolSpec(name);
  if (!spec) throw new Error(name);
  const result = await executeDeviceTool(
    db,
    spec,
    makeToolCtx({
      db,
      tenant_id: harness.server.tenantId,
      conversation_id,
      actor_id: harness.server.userId,
      principal: person(),
      surface: "web",
      tool_call_id,
      locale: "de",
    }),
    input,
  );
  return { result, tool_call_id };
}

async function openPage(conversation_id: string) {
  const { db, tenantId: tenant_id } = harness.server;
  const id = await insertToolCall(db, {
    tenant_id,
    conversation_id,
    tool: "browser_open",
    input: { url: WEBSITE },
    approval_required: false,
  });
  await recordDeviceStep(db, tenant_id, id, {
    tool: "browser_open",
    device_id: runner.device_id,
    origin: WEBSITE,
    snapshot_id: null,
    window_id: null,
    state_hash: null,
    app: null,
    refs: null,
    filled: [],
  });
}

async function handover(conversation_id: string, name = "browser_handover") {
  if (name === "browser_handover") await openPage(conversation_id);
  const { result, tool_call_id } = await tool(conversation_id, name, { reason: REASON });
  const elicitation_id = result.pause?.elicitation_id ?? "";
  expect(elicitation_id).not.toBe("");
  return { result, tool_call_id, elicitation_id, conversation_id };
}

async function toolCall(id: string) {
  const [row] = await harness.server.db
    .select()
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.id, id));
  if (!row) throw new Error("no tool call");
  return row;
}

async function card(id: string) {
  const [row] = await harness.server.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.id, id));
  if (!row) throw new Error("no card");
  return row;
}

async function commands(tool_call_id: string) {
  return harness.server.db
    .select()
    .from(deviceCommands)
    .where(eq(deviceCommands.step_id, tool_call_id))
    .orderBy(desc(deviceCommands.created_at));
}

async function choose(
  waiting: { conversation_id: string; elicitation_id: string },
  value: string,
  by = person(),
) {
  getMockProvider().setConversePlan(waiting.conversation_id, [{ text: "Alles klar." }]);
  return respondElicitationForTest(
    {
      tenant_id: harness.server.tenantId,
      conversation_id: waiting.conversation_id,
      elicitation_id: waiting.elicitation_id,
      actor_id: by.id,
      principal: by,
      output: { value },
    },
    harness.server.db,
  );
}

const post = (conversation_id: string, path: string, headers = session) =>
  fetch(`${harness.server.baseUrl}/v1/conversations/${conversation_id}/takeover${path}`, {
    method: "POST",
    headers,
  });

describe("a handover waits as a card", () => {
  test("the turn pauses with the reason and three answers, and the device stays free", async () => {
    const waiting = await handover(await chat());
    expect(waiting.result.pause).toMatchObject({
      tool_name: "ask_user_choice",
      summary: REASON,
      input: {
        kind: "device_handover",
        question: REASON,
        handover: { device_id: runner.device_id, capability: "browser", reason: REASON },
      },
    });
    expect((await toolCall(waiting.tool_call_id)).outcome).toBe("pending");
    expect(await commands(waiting.tool_call_id)).toHaveLength(0);
    expect(pendingPrompt((await card(waiting.elicitation_id)).input, "ask_user_choice")).toEqual({
      prompt: {
        question: REASON,
        kind: "device_handover",
        handover: expect.objectContaining({ device_id: runner.device_id }),
      },
    });
  });

  test("without an open page there is nothing to hand over", async () => {
    const conversation_id = await chat();
    const { result } = await tool(conversation_id, "browser_handover", { reason: REASON });
    expect(result.pause).toBeUndefined();
    expect(JSON.stringify(result)).toContain("no_page_open");
    expect(JSON.stringify(result)).toContain("Open the page first");
  });

  test("a chat has no time limit: after an hour the card still waits and can be answered", async () => {
    const waiting = await handover(await chat());
    const row = await card(waiting.elicitation_id);
    expect(row.input).not.toHaveProperty("expires_at");
    expect(row.expires_at.getTime() - LIVE_NOW().getTime()).toBeGreaterThan(6 * 86_400_000);
    await harness.server.db
      .update(conversationElicitations)
      .set({ created_at: new Date(LIVE_NOW().getTime() - 3_600_000) })
      .where(eq(conversationElicitations.id, waiting.elicitation_id));
    await expireDueElicitations(
      { expired_count: 0, completed_count: 0 },
      "handover-tick",
      harness.server.db,
    );
    expect((await card(waiting.elicitation_id)).status).toBe("pending");
    await choose(waiting, "handed_back");
    expect((await toolCall(waiting.tool_call_id)).output).toMatchObject({
      outcome: "handed_back",
    });
  });

  test("another chat uses the same device while the card waits", async () => {
    await handover(await chat());
    const other = await chat();
    const opening = tool(other, "browser_open", { url: "https://shop.example.com" });
    const [row] = await waitFor(
      async () => {
        const rows = await harness.server.db
          .select()
          .from(deviceCommands)
          .where(eq(deviceCommands.conversation_id, other));
        return rows.length > 0 ? rows : undefined;
      },
      { label: "the other chat's command", sleepMs: 20 },
    );
    await call(runner, "POST", `/v1/device-runner/commands/${row?.id}/claim`, {});
    await call(runner, "POST", `/v1/device-runner/commands/${row?.id}/result`, {
      status: "done",
      output: {},
      evidence: {},
    });
    expect((await opening).result.ok).toBe(true);
  });

  test("the app handover waits the same way and has no live page", async () => {
    const waiting = await handover(await chat(), "computer_handover");
    const opened = await post(waiting.conversation_id, "/open");
    expect(opened.status).toBe(409);
    expect(await opened.json()).toMatchObject({ code: "no_live_page" });
    await choose(waiting, "handed_back");
    expect((await toolCall(waiting.tool_call_id)).outcome).toBe("ok");
  });
});

describe("the answers", () => {
  test("“Done, continue” lets the model look at the page again", async () => {
    const waiting = await handover(await chat());
    const turn = await choose(waiting, "handed_back");
    expect(turn.result.status).not.toBe("awaiting_input");
    const row = await toolCall(waiting.tool_call_id);
    expect(row.outcome).toBe("ok");
    expect(row.output).toMatchObject({ outcome: "handed_back" });
    expect(JSON.stringify(row.output)).toContain("new snapshot");
    expect(row.confirmation_data).toMatchObject({ device_step: { tool: "browser_handover" } });
  });

  test("“Skip this step” is not asked again for the same website", async () => {
    const conversation_id = await chat();
    const waiting = await handover(conversation_id);
    await choose(waiting, "continue_without");
    expect((await toolCall(waiting.tool_call_id)).output).toMatchObject({
      outcome: "continue_without",
    });
    const again = await tool(conversation_id, "browser_handover", { reason: REASON });
    expect(again.result.pause).toBeUndefined();
    expect(JSON.stringify(again.result)).toContain("handover_declined");
  });

  test("only “Stop” is reported as a stop", async () => {
    const waiting = await handover(await chat());
    await choose(waiting, "stopped");
    const row = await toolCall(waiting.tool_call_id);
    expect(row.outcome).toBe("denied");
    expect(row.output).toMatchObject({ outcome: "stopped", error_code: "device_stopped" });
  });

  test("a chat message answers the card and the same turn goes on with it", async () => {
    const waiting = await handover(await chat());
    await appendUserMessage(
      {
        tenant_id: harness.server.tenantId,
        conversation_id: waiting.conversation_id,
        actor_id: harness.server.userId,
        principal: person(),
        message: "Nimm lieber einen anderen Shop",
      },
      harness.server.db,
    );
    expect(await card(waiting.elicitation_id)).toMatchObject({
      status: "cancelled",
      decision_reason: "answered_in_chat",
    });
    expect((await toolCall(waiting.tool_call_id)).output).toMatchObject({ outcome: "answered" });
    const [conversation] = await harness.server.db
      .select({ status: conversations.status })
      .from(conversations)
      .where(eq(conversations.id, waiting.conversation_id));
    expect(conversation?.status).toBe("active");
  });

  test("typing the label answers the card itself", async () => {
    const waiting = await handover(await chat());
    const typed = appendUserMessage(
      {
        tenant_id: harness.server.tenantId,
        conversation_id: waiting.conversation_id,
        actor_id: harness.server.userId,
        principal: person(),
        message: "Fertig, weitermachen",
      },
      harness.server.db,
    );
    await expect(typed).rejects.toBeInstanceOf(PendingElicitationBlockedError);
    expect((await card(waiting.elicitation_id)).status).toBe("pending");
  });

  test("an answer never counts as an instruction", async () => {
    const waiting = await handover(await chat());
    await choose(waiting, "handed_back");
    const evidence = await loadCoverEvidence(
      harness.server.db,
      harness.server.tenantId,
      waiting.conversation_id,
    );
    expect(evidence.segments.map((segment) => segment.kind)).toEqual(["message"]);
  });

  test("nobody else can answer it", async () => {
    const waiting = await handover(await chat());
    await harness.server.db
      .update(conversations)
      .set({ owner_id: stranger })
      .where(eq(conversations.id, waiting.conversation_id));
    await expect(choose(waiting, "handed_back", person(stranger))).rejects.toBeInstanceOf(
      HandoverForbiddenError,
    );
    expect((await card(waiting.elicitation_id)).status).toBe("pending");
  });
});

describe("the live page is open only while someone looks", () => {
  test("open, close and open again; the card keeps waiting and answering ends the page", async () => {
    const waiting = await handover(await chat());
    const opened = await post(waiting.conversation_id, "/open");
    expect(opened.status).toBe(200);
    const [first] = await commands(waiting.tool_call_id);
    expect(first).toMatchObject({ kind: "browser.handover", state: "pending" });
    const claimed = await call(runner, "POST", `/v1/device-runner/commands/${first?.id}/claim`, {});
    expect(((await claimed.json()) as { args: unknown }).args).toMatchObject({ reason: REASON });

    expect((await post(waiting.conversation_id, "/close")).status).toBe(200);
    expect((await commands(waiting.tool_call_id)).map((row) => row.state)).toEqual(["cancelled"]);
    expect((await card(waiting.elicitation_id)).status).toBe("pending");

    expect((await post(waiting.conversation_id, "/open")).status).toBe(200);
    await choose(waiting, "handed_back");
    expect((await commands(waiting.tool_call_id)).map((row) => row.state)).toEqual([
      "cancelled",
      "cancelled",
    ]);
  });

  test("the end of the page on the device does not answer the card", async () => {
    const waiting = await handover(await chat());
    await post(waiting.conversation_id, "/open");
    const [view] = await commands(waiting.tool_call_id);
    await call(runner, "POST", `/v1/device-runner/commands/${view?.id}/claim`, {});
    await call(runner, "POST", `/v1/device-runner/commands/${view?.id}/result`, {
      status: "failed",
      code: "handover_timed_out",
      detail: "",
    });
    expect((await card(waiting.elicitation_id)).status).toBe("pending");
    expect((await toolCall(waiting.tool_call_id)).outcome).toBe("pending");
  });

  test("another person gets 404, a person without the Cockpit 403", async () => {
    const waiting = await handover(await chat());
    const other = {
      ...(await browserSessionHeaders(harness.server, stranger)),
      "x-subkit-client": "cockpit",
    };
    expect((await post(waiting.conversation_id, "/open", other)).status).toBe(404);
    const { "x-subkit-client": _client, ...outside } = session;
    expect((await post(waiting.conversation_id, "/open", outside)).status).toBe(403);
    expect(await commands(waiting.tool_call_id)).toHaveLength(0);
  });
});

describe("attention", () => {
  test("counts the waiting card, links to the chat and drops it once answered", async () => {
    const device = async () =>
      (await waitingHandovers(harness.server.db, harness.server.tenantId, LIVE_NOW())).find(
        (entry) => entry.device_id === runner.device_id,
      )?.steps ?? 0;
    const before = await device();
    const waiting = await handover(await chat());
    expect(await device()).toBe(before + 1);
    const told = await harness.server.db
      .select({ payload: events.payload })
      .from(events)
      .where(
        and(
          eq(events.tenant_id, harness.server.tenantId),
          eq(events.type, "device.handover_waiting"),
        ),
      );
    expect(JSON.stringify(told)).toContain(waiting.conversation_id);
    await choose(waiting, "handed_back");
    expect(await device()).toBe(before);
  });
});
