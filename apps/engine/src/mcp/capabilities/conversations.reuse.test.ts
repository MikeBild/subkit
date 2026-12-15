import { describe, expect, test } from "bun:test";
import { and, asc, eq, sql } from "drizzle-orm";
import { forkConversation } from "../../conversations/public/lifecycle.ts";
import { auditLog, conversationMessages, conversations, users } from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { handleConversationTool } from "./conversations.ts";
import {
  finishQueuedConversation,
  foreignPrincipal,
  principal,
  seedWorkflow,
  setupConversationCapabilities,
  testDb,
} from "./tests/conversations-fixtures.ts";

setupConversationCapabilities();

type Result = Awaited<ReturnType<typeof handleConversationTool>>;
type Principal = typeof principal;

function body(result: Result) {
  return JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>;
}

function start(args: Record<string, unknown>, who: Principal = principal) {
  return handleConversationTool({
    db: testDb.db,
    principal: who,
    name: "conversation_start",
    args,
  });
}

async function startAndFinish(args: Record<string, unknown>, who: Principal = principal) {
  const result = await start(args, who);
  expect(result.isError).toBe(false);
  const id = body(result).conversation_id as string;
  await finishQueuedConversation(id);
  return { result, id };
}

async function rowsWithKey(key: string) {
  return testDb.db
    .select({ id: conversations.id, owner_id: conversations.owner_id })
    .from(conversations)
    .where(eq(conversations.correlation_key, key));
}

async function userMessages(conversationId: string) {
  const rows = await testDb.db
    .select({ content: conversationMessages.content })
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.conversation_id, conversationId),
        eq(conversationMessages.role, "user"),
      ),
    )
    .orderBy(asc(conversationMessages.created_at));
  return rows.map((row) => (row.content as { text?: string } | null)?.text ?? row.content);
}

async function createdAudits(conversationId: string) {
  const rows = await testDb.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(eq(auditLog.action, "conversation.created"), eq(auditLog.resource_id, conversationId)),
    );
  return rows.length;
}

async function setStatus(id: string, status: "awaiting_input" | "committed" | "abandoned") {
  await testDb.db.update(conversations).set({ status }).where(eq(conversations.id, id));
}

let colleagues = 0;

async function colleague(): Promise<Principal> {
  colleagues += 1;
  const [user] = await testDb.db
    .insert(users)
    .values({
      tenant_id: principal.tenant_id,
      email: `colleague-${colleagues}@test.local`,
      role_id: await builtinRoleId(testDb.db, "admin"),
    })
    .returning();
  return { ...principal, id: user!.id };
}

describe("conversation_start with a correlation_key", () => {
  test("the same key continues the same conversation with the next message", async () => {
    const first = await startAndFinish({
      message: "Draft the weekly report.",
      correlation_key: "t1",
    });
    expect(body(first.result)).toMatchObject({ correlation_key: "t1" });
    expect(body(first.result).resumed).toBeUndefined();

    const second = await start({ message: "Add the open tickets.", correlation_key: "t1" });
    expect(second.isError).toBe(false);
    expect(body(second)).toMatchObject({
      conversation_id: first.id,
      resumed: true,
      correlation_key: "t1",
      status: "working",
    });
    await finishQueuedConversation(first.id);

    expect(await rowsWithKey("t1")).toHaveLength(1);
    expect(await userMessages(first.id)).toEqual([
      "Draft the weekly report.",
      "Add the open tickets.",
    ]);
    expect(await createdAudits(first.id)).toBe(1);
  });

  test("surrounding whitespace does not split a thread", async () => {
    const first = await startAndFinish({ message: "One.", correlation_key: "t-trim" });
    const again = await start({ message: "Two.", correlation_key: "  t-trim  " });
    expect(body(again).conversation_id).toBe(first.id);
    await finishQueuedConversation(first.id);
  });

  test("different keys are different work, even about the same workflow", async () => {
    const target = await seedWorkflow("two-threads", []);
    const a = await startAndFinish({
      message: "Fix the subject line.",
      workflow_id: target.workflow_id,
      correlation_key: "fix",
    });
    const b = await startAndFinish({
      message: "Add a new field.",
      workflow_id: target.workflow_id,
      correlation_key: "feature",
    });
    expect(a.id).not.toBe(b.id);
    expect(body(b.result).related_open_conversations).toMatchObject({
      conversations: [{ conversation_id: a.id }],
    });
  });

  test("a key never reaches another person's or another workspace's conversation", async () => {
    const mine = await startAndFinish({ message: "Mine.", correlation_key: "shared-name" });
    const other = await colleague();
    const theirs = await startAndFinish(
      { message: "Theirs.", correlation_key: "shared-name" },
      other,
    );
    expect(theirs.id).not.toBe(mine.id);
    const foreign = await start(
      { message: "Foreign.", correlation_key: "shared-name" },
      foreignPrincipal,
    );
    expect(foreign.isError).toBe(false);
    expect(body(foreign).conversation_id).not.toBe(mine.id);
    expect(body(foreign).resumed).toBeUndefined();
    expect(await userMessages(mine.id)).toEqual(["Mine."]);
    const owners = (await rowsWithKey("shared-name")).map((row) => row.owner_id).sort();
    expect(owners).toEqual([principal.id, other.id, foreignPrincipal.id].sort());
  });

  test("a committed conversation is continued, an abandoned one frees the key", async () => {
    const first = await startAndFinish({ message: "Build it.", correlation_key: "life" });
    await setStatus(first.id, "committed");
    const continued = await start({ message: "Change the schedule.", correlation_key: "life" });
    expect(body(continued)).toMatchObject({ conversation_id: first.id, resumed: true });
    await finishQueuedConversation(first.id);

    await setStatus(first.id, "abandoned");
    const fresh = await startAndFinish({ message: "Start over.", correlation_key: "life" });
    expect(fresh.id).not.toBe(first.id);
    expect(body(fresh.result).resumed).toBeUndefined();
    expect(await userMessages(fresh.id)).toEqual(["Start over."]);
  });

  test("a conversation waiting for an answer points to the question and adds nothing", async () => {
    const first = await startAndFinish({ message: "Ask me first.", correlation_key: "waiting" });
    await setStatus(first.id, "awaiting_input");
    const again = await start({ message: "Here is more.", correlation_key: "waiting" });
    expect(again.isError).toBe(false);
    expect(body(again)).toMatchObject({
      conversation_id: first.id,
      status: "awaiting_input",
      message_appended: false,
    });
    expect(await userMessages(first.id)).toEqual(["Ask me first."]);
  });

  test("a retried start while the first turn still runs adds nothing and starts nothing", async () => {
    const first = await start({ message: "Long job.", correlation_key: "retry" });
    const id = body(first).conversation_id as string;
    const retried = await start({ message: "Long job.", correlation_key: "retry" });
    expect(retried.isError).toBe(true);
    expect(body(retried)).toMatchObject({
      code: "conversation_turn_in_progress",
      conversation_id: id,
      message_appended: false,
    });
    await finishQueuedConversation(id);
    expect(await rowsWithKey("retry")).toHaveLength(1);
    expect(await userMessages(id)).toEqual(["Long job."]);
  });

  test("simultaneous starts with one key end in one conversation", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        start({ message: `Parallel ${index}.`, correlation_key: "parallel" }),
      ),
    );
    const ids = new Set(results.map((result) => body(result).conversation_id));
    expect(ids.size).toBe(1);
    const [id] = [...ids] as string[];
    await finishQueuedConversation(id!);
    expect(await rowsWithKey("parallel")).toHaveLength(1);
    expect(await createdAudits(id!)).toBe(1);
    for (const result of results)
      if (result.isError) expect(body(result).code).toBe("conversation_turn_in_progress");
  });

  test("a key that belongs to another workflow is refused and changes nothing", async () => {
    const a = await seedWorkflow("conflict-a", []);
    const b = await seedWorkflow("conflict-b", []);
    const first = await startAndFinish({
      message: "About A.",
      workflow_id: a.workflow_id,
      correlation_key: "subject",
    });
    const wrong = await start({
      message: "About B.",
      workflow_id: b.workflow_id,
      correlation_key: "subject",
    });
    expect(wrong.isError).toBe(true);
    expect(body(wrong)).toMatchObject({
      code: "correlation_key_conflict",
      conversation_id: first.id,
      existing_workflow_id: a.workflow_id,
    });
    expect(await userMessages(first.id)).toEqual(["About A."]);
    expect(await rowsWithKey("subject")).toHaveLength(1);
    const same = await start({
      message: "More about A.",
      workflow_id: a.workflow_id,
      correlation_key: "subject",
    });
    expect(body(same)).toMatchObject({ conversation_id: first.id, resumed: true });
    await finishQueuedConversation(first.id);
  });

  test("invalid keys are refused before anything is created", async () => {
    const before = await testDb.db.execute(sql`SELECT count(*)::int AS n FROM conversations`);
    for (const key of ["", "   ", "k".repeat(201), "a\u0000b"]) {
      const refused = await start({ message: "Nope.", correlation_key: key });
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toContain("correlation_key");
    }
    const after = await testDb.db.execute(sql`SELECT count(*)::int AS n FROM conversations`);
    expect((after.rows[0] as { n: number }).n).toBe((before.rows[0] as { n: number }).n);
  });

  test("a fork does not take the key with it", async () => {
    const first = await startAndFinish({ message: "Original.", correlation_key: "forked" });
    const [anchor] = await testDb.db
      .select({ id: conversationMessages.id })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversation_id, first.id))
      .orderBy(asc(conversationMessages.created_at));
    const fork = await forkConversation(
      {
        tenant_id: principal.tenant_id,
        source_conversation_id: first.id,
        anchor_message_id: anchor!.id,
        actor_id: principal.id,
        actor_type: "user",
        request_source: "mcp",
      },
      testDb.db,
    );
    expect(fork?.conversation.correlation_key).toBeNull();
    const again = await start({ message: "Back to the original.", correlation_key: "forked" });
    expect(body(again).conversation_id).toBe(first.id);
    await finishQueuedConversation(first.id);
  });
});

describe("conversation_start without a correlation_key", () => {
  test("starts a new conversation and lists the open ones about the same workflow", async () => {
    const target = await seedWorkflow("hint-only", []);
    const first = await startAndFinish({ message: "First.", workflow_id: target.workflow_id });
    expect(body(first.result).related_open_conversations).toBeUndefined();
    const second = await startAndFinish({ message: "Second.", workflow_id: target.workflow_id });
    expect(second.id).not.toBe(first.id);
    expect(body(second.result).related_open_conversations).toMatchObject({
      conversations: [{ conversation_id: first.id, status: "active" }],
    });
  });

  test("closed conversations and other workflows are not suggested", async () => {
    const target = await seedWorkflow("hint-closed", []);
    const other = await seedWorkflow("hint-other", []);
    const closed = await startAndFinish({ message: "Done.", workflow_id: target.workflow_id });
    await setStatus(closed.id, "abandoned");
    await startAndFinish({ message: "Elsewhere.", workflow_id: other.workflow_id });
    const fresh = await startAndFinish({ message: "New.", workflow_id: target.workflow_id });
    expect(body(fresh.result).related_open_conversations).toBeUndefined();
  });

  test("suggest_related_conversations puts the workflow's open conversation first", async () => {
    const target = await seedWorkflow("suggest-first", []);
    const open = await startAndFinish({ message: "Change it.", workflow_id: target.workflow_id });
    await setStatus(open.id, "awaiting_input");
    const suggested = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "suggest_related_conversations",
      args: { message: "Something unrelated.", workflow_id: target.workflow_id },
    });
    const list = body(suggested).suggestions as Array<Record<string, unknown>>;
    expect(list[0]).toMatchObject({
      conversation_id: open.id,
      status: "awaiting_input",
      match: "same_workflow",
      cosine: null,
    });
  });
});
