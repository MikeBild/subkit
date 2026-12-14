import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { runElicitationExpiry } from "../../conversations/scheduled/elicitation-expiry-runner.ts";
import {
  conversationElicitations,
  conversations,
  conversationToolCalls,
  conversationTurns,
  mcpTasks,
} from "../../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../../http/tests/setup.ts";
import { handleConversationTool } from "../../mcp/capabilities/conversations.ts";

let srv: HttpTestServer;

const expiredAt = new Date(Date.now() - 60_000); // 1 minute ago allow-wall-clock

beforeAll(async () => {
  srv = await createHttpTestServer("elicitation-expiry-get");
}, 60_000);

afterAll(async () => {
  await srv.cleanup();
}, 30_000);

async function seedConversation(status: "active" | "awaiting_input"): Promise<string> {
  const [row] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, status })
    .returning();
  if (!row) throw new Error("seed conversation failed");
  return row.id;
}

async function seedQuestion(conversationId: string): Promise<string> {
  const [call] = await srv.db
    .insert(conversationToolCalls)
    .values({
      tenant_id: srv.tenantId,
      conversation_id: conversationId,
      tool: "ask_user_confirm",
      input: { message: "Proceed with the plan?" },
    })
    .returning();
  if (!call) throw new Error("seed tool call failed");
  const [row] = await srv.db
    .insert(conversationElicitations)
    .values({
      tenant_id: srv.tenantId,
      conversation_id: conversationId,
      tool_call_id: call.id,
      tool_name: "ask_user_confirm",
      summary: "Proceed with the plan?",
      input: { kind: "confirm", message: "Proceed with the plan?" },
      status: "pending",
      expires_at: expiredAt,
    })
    .returning();
  if (!row) throw new Error("seed elicitation failed");
  await srv.db.execute(
    `UPDATE conversation_elicitations SET created_at = now() - interval '20 minutes' WHERE id = '${row.id}'`,
  );
  return row.id;
}

async function readElicitationStatus(id: string): Promise<string | undefined> {
  const [row] = await srv.db
    .select({ status: conversationElicitations.status })
    .from(conversationElicitations)
    .where(eq(conversationElicitations.id, id))
    .limit(1);
  return row?.status;
}

async function readConversationStatus(id: string): Promise<string | undefined> {
  const [row] = await srv.db
    .select({ status: conversations.status })
    .from(conversations)
    .where(eq(conversations.id, id))
    .limit(1);
  return row?.status;
}

describe("runElicitationExpiry — conversation_get reports no phantom work", () => {
  const principal = () => ({
    kind: "user" as const,
    id: srv.userId,
    tenant_id: srv.tenantId,
    provider: "api_key" as const,
    roles: ["admin"],
  });

  async function conversationGet(conversationId: string) {
    const got = await handleConversationTool({
      db: srv.db,
      principal: principal(),
      name: "conversation_get",
      args: { conversation_id: conversationId },
    });
    expect(got.isError).toBe(false);
    return JSON.parse(got.content[0]?.text ?? "{}") as {
      status?: string;
      idle_reason?: string;
      phase?: string;
      failure_reason?: string;
    };
  }

  async function expireOpenQuestion(conversationId: string): Promise<void> {
    const elicitationId = await seedQuestion(conversationId);
    expect((await conversationGet(conversationId)).status).toBe("input_required");
    await runElicitationExpiry(new Date(), srv.db); // allow-wall-clock
    expect(await readElicitationStatus(elicitationId)).toBe("timeout");
    expect(await readConversationStatus(conversationId)).toBe("active");
  }

  test("an expired question without a running turn reads as completed, not working", async () => {
    const conversationId = await seedConversation("awaiting_input");
    await expireOpenQuestion(conversationId);

    const body = await conversationGet(conversationId);
    expect(body.status).toBe("completed");
    expect(body.idle_reason).toBe("question_expired");
  });

  test("an unfinished MCP task whose question expired reads as completed, not working", async () => {
    const conversationId = await seedConversation("awaiting_input");
    await srv.db.insert(mcpTasks).values({
      tenant_id: srv.tenantId,
      conversation_id: conversationId,
      turn_seq: 1,
      kind: "start",
      actor_id: srv.userId,
      actor_kind: "user",
      request_source: "mcp",
    });
    await expireOpenQuestion(conversationId);

    const body = await conversationGet(conversationId);
    expect(body.status).toBe("completed");
    expect(body.idle_reason).toBe("question_expired");
  });

  test("an unfinished MCP task without a turn or question reads as failed", async () => {
    const conversationId = await seedConversation("active");
    await srv.db.insert(mcpTasks).values({
      tenant_id: srv.tenantId,
      conversation_id: conversationId,
      turn_seq: 1,
      kind: "start",
      actor_id: srv.userId,
      actor_kind: "user",
      request_source: "mcp",
    });

    const body = await conversationGet(conversationId);
    expect(body.status).toBe("failed");
    expect(body.failure_reason).toBe("conversation_turn_ended_without_result");
  });

  test("a finished turn after the expired question reads as plain idle", async () => {
    const conversationId = await seedConversation("awaiting_input");
    await expireOpenQuestion(conversationId);
    await srv.db.insert(conversationTurns).values({
      tenant_id: srv.tenantId,
      conversation_id: conversationId,
      state: "completed",
    });

    const body = await conversationGet(conversationId);
    expect(body.status).toBe("completed");
    expect(body.idle_reason).toBe("idle");
  });

  test.each(["queued", "running", "parked"] as const)(
    "a %s turn after the expired question still reads as working",
    async (state) => {
      const conversationId = await seedConversation("awaiting_input");
      await expireOpenQuestion(conversationId);
      await srv.db.insert(conversationTurns).values({
        tenant_id: srv.tenantId,
        conversation_id: conversationId,
        state,
      });

      const body = await conversationGet(conversationId);
      expect(body.status).toBe("working");
      expect(body.idle_reason).toBeUndefined();
    },
  );
});
