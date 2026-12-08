import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../../auth/types.ts";
import { closeDb, type Db } from "../../../db/client.ts";
import {
  conversationElicitations,
  conversations,
  conversationToolCalls,
  externalApprovalPolicies,
  userSetupPreferences,
  users,
} from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { EngineClient } from "../../../engine-client/index.ts";
import {
  __resetMcpClientPoolForTests,
  __setMcpPoolFactoriesForTests,
  type McpClientLike,
} from "../../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../../mcp/client/test-fixtures.ts";
import { builtinRoleId } from "../../../rbac/roles.ts";
import { testEnv } from "../../../test-helpers/determinism/env.ts";
import { seedTenant } from "../../../test-helpers/seed.ts";
import { resolveElicitationAndReactivate } from "../../elicitations.ts";
import { buildMessages } from "../../parts.ts";
import { maybeAutoPersistFromElicitation } from "../../persistence/auto-persist/index.ts";
import { pendingPrompt } from "../../resume.ts";
import { getConversation } from "../../service/get.ts";
import { freshSignals } from "../../tests/turn-signals.ts";
import type { TurnEvent } from "../../types.ts";
import type { ToolContext } from "../index.ts";
import { buildExternalMcpTools } from "../sdk-wrap/external-mcp-tools.ts";

let remoteCalls = 0;

const fakeClient: McpClientLike = {
  async connect() {},
  async listTools() {
    return {
      tools: [
        {
          name: "search_items",
          title: "Search saved questions and dashboards",
          description: "Search Metabase.\nSecond line the card never shows.",
          inputSchema: { type: "object", properties: { q: { type: "string" } } },
        },
      ],
    };
  },
  async callTool() {
    remoteCalls += 1;
    return { content: [{ type: "text", text: "3 results" }], isError: false };
  },
  async readResource() {
    return { contents: [] };
  },
  async getPrompt() {
    return { messages: [] };
  },
  async close() {},
};

type Execute = (
  input: Record<string, unknown>,
) => Promise<{ ok: boolean; data: Record<string, unknown> }>;

let ctx: TestDb;
let tenant_id: string;
let actor_id: string;
const _origDatabaseUrl = testEnv.DATABASE_URL;

beforeAll(async () => {
  __setMcpPoolFactoriesForTests({
    lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
    makeClient: () => fakeClient,
  });
  ctx = await createTestDb("external-mcp-approval-lifecycle");
  await closeDb();
  testEnv.DATABASE_URL = ctx.url;
  tenant_id = (
    await seedTenant(ctx.db, { slug: "t-mcp-lifecycle", display_name: "MCP Approval Lifecycle" })
  ).id;
  const [person] = await ctx.db
    .insert(users)
    .values({
      tenant_id,
      email: "approver@lifecycle.test.local",
      role_id: await builtinRoleId(ctx.db, "admin"),
    })
    .returning();
  actor_id = person!.id;
  await seedMcpConnector(ctx.db, {
    tenant_id,
    slug: "metabase-reporting-mcp",
    display_name: "Metabase Reporting MCP",
    transport: "http",
    url: "https://metabase.lifecycletest.example.com/mcp",
  });
}, 30_000);

afterAll(async () => {
  __setMcpPoolFactoriesForTests(null);
  __resetMcpClientPoolForTests();
  await closeDb();
  if (_origDatabaseUrl === undefined) delete testEnv.DATABASE_URL;
  else testEnv.DATABASE_URL = _origDatabaseUrl;
  await ctx.cleanup();
}, 30_000);

async function paletteTool(conversation_id: string, ask = false): Promise<Execute> {
  __resetMcpClientPoolForTests();
  const db = ctx.db as unknown as Db;
  const toolCtx: ToolContext = {
    db,
    tenant_id,
    conversation_id,
    actor_id,
    ask_before_writing: ask,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({ tenant_id, actor_id, actor_type: "user", db }),
    getDraft: () => ({ workflow: { name: "", steps: [] } }),
    setDraft: async () => {},
  };
  const principal: ResolvedPrincipal = {
    provider: "test",
    kind: "user",
    id: actor_id,
    tenant_id,
    roles: ["admin"],
  };
  const events: TurnEvent[] = [];
  const tools = await buildExternalMcpTools({
    db,
    principal,
    ctx: toolCtx,
    signals: freshSignals(),
    events,
  });
  const tool = tools["mcp_metabase-reporting-mcp__search_items"] as unknown as {
    execute: Execute;
  };
  expect(tool).toBeDefined();
  return tool.execute;
}

async function newConversation(): Promise<string> {
  const [conv] = await ctx.db
    .insert(conversations)
    .values({ tenant_id, status: "active" })
    .returning({ id: conversations.id });
  return conv!.id;
}

async function pendingConfirm(conversation_id: string) {
  const [row] = await ctx.db
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  expect(row).toBeDefined();
  return row!;
}

async function answer(conversation_id: string, confirmed: boolean) {
  const elicitation = await pendingConfirm(conversation_id);
  const output = { confirmed };
  const resolved = await resolveElicitationAndReactivate(
    {
      tenant_id,
      conversation_id,
      id: elicitation.id,
      output,
      decided_by: { kind: "user", id: actor_id },
      ...(confirmed ? {} : { status: "cancelled" as const, reason: "user_declined" }),
    },
    ctx.db as unknown as Db,
  );
  expect(resolved.kind).toBe("resolved");
  await maybeAutoPersistFromElicitation({
    tenant_id,
    conversation_id,
    actor_id,
    answer_actor: { kind: "human", user_id: actor_id, via: "chat" },
    elicitation_output: output,
    elicitation: { id: elicitation.id, tool_name: elicitation.tool_name, input: elicitation.input },
    db: ctx.db as unknown as Db,
  });
}

async function toolCallRows(conversation_id: string) {
  return ctx.db
    .select()
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, tenant_id),
        eq(conversationToolCalls.conversation_id, conversation_id),
      ),
    );
}

describe("external MCP tool approval", () => {
  test("asks in words a person recognises, and carries the subject as data", async () => {
    const conversation_id = await newConversation();
    const execute = await paletteTool(conversation_id);
    const paused = await execute({ q: "revenue" });
    expect(paused.data.status).toBe("awaiting_confirmation");

    const elicitation = await pendingConfirm(conversation_id);
    const input = elicitation.input as Record<string, unknown>;
    expect(input.question).toBe('Run the tool "search_items" on Metabase Reporting MCP?');
    expect(String(input.question)).not.toContain("mcp_");
    expect(elicitation.summary).not.toContain("mcp_");
    expect(input.external_tool).toEqual({
      connector: "Metabase Reporting MCP",
      tool: "search_items",
      server_claim: "Search saved questions and dashboards",
    });
    expect((input.commit_intent as { description?: unknown }).description).toBe(
      'Lets the tool "search_items" on Metabase Reporting MCP run once.',
    );
    expect(pendingPrompt(input).prompt).toMatchObject({
      intent_kind: "grant_relayed_tool_call",
      external_tool: {
        connector: "Metabase Reporting MCP",
        tool: "search_items",
        server_claim: "Search saved questions and dashboards",
      },
    });
    expect(remoteCalls).toBe(0);
  });

  test("an approved call leaves no pending row behind and runs exactly once", async () => {
    remoteCalls = 0;
    const conversation_id = await newConversation();
    const execute = await paletteTool(conversation_id);
    const paused = await execute({ q: "revenue" });
    const confirm_id = paused.data.confirm_id as string;
    expect(typeof confirm_id).toBe("string");

    await answer(conversation_id, true);
    const reissued = await execute({
      q: "revenue",
      __policy_confirmed: true,
      __policy_confirm_id: confirm_id,
    });
    expect(reissued.ok).toBe(true);
    expect(remoteCalls).toBe(1);

    const rows = await toolCallRows(conversation_id);
    expect(rows.filter((row) => row.outcome === "pending")).toEqual([]);
    const pausedRow = rows.find(
      (row) => (row.output as Record<string, unknown> | null)?.confirm_id === confirm_id,
    );
    expect(pausedRow?.outcome).toBe("ok");
    expect((pausedRow?.output as Record<string, unknown> | undefined)?.status).toBe(
      "awaiting_confirmation",
    );

    expect(rows).toHaveLength(3);
    const detail = await getConversation(tenant_id, conversation_id, ctx.db as unknown as Db);
    const parts = buildMessages(detail!.messages, detail!.tool_calls).flatMap((m) => m.parts);
    const cards = parts.filter((part) => part.type === "tool_result");
    const ran = rows.find((row) => row.id !== pausedRow?.id && row.parent_message_id !== null);
    expect(cards.map((card) => card.call_id)).toEqual([pausedRow!.id, ran!.id]);
    expect(cards.map((card) => card.outcome)).toEqual(["ok", "ok"]);
  });

  test("a declined call ends its paused row as denied and never runs", async () => {
    remoteCalls = 0;
    const conversation_id = await newConversation();
    const execute = await paletteTool(conversation_id);
    const paused = await execute({ q: "revenue" });
    await answer(conversation_id, false);

    const rows = await toolCallRows(conversation_id);
    expect(rows.filter((row) => row.outcome === "pending")).toEqual([]);
    const pausedRow = rows.find(
      (row) =>
        (row.output as Record<string, unknown> | null)?.confirm_id === paused.data.confirm_id,
    );
    expect(pausedRow?.outcome).toBe("denied");
    expect(remoteCalls).toBe(0);
  });
});

test("a tenant rule sends repeated MCP calls directly and the person's explicit choice still asks", async () => {
  const previous = remoteCalls;
  await ctx.db.insert(externalApprovalPolicies).values({
    tenant_id,
    revision: 1,
    rules: [{ area: "mcp", connector_id: null, operation: null, mode: "allow" }],
  });
  const execute = await paletteTool(await newConversation());
  for (const q of ["first", "second"]) expect((await execute({ q })).data.status).toBe("succeeded");
  expect(remoteCalls).toBe(previous + 2);
  await ctx.db
    .insert(userSetupPreferences)
    .values({ tenant_id, user_id: actor_id, ask_before_writing: true });
  const protectedCall = await paletteTool(await newConversation(), true);
  expect((await protectedCall({ q: "protected" })).data.status).toBe("awaiting_confirmation");
  expect(remoteCalls).toBe(previous + 2);
});
