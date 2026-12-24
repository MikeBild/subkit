import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { conversationMessages, conversations, tenants } from "../../db/schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../../db/tests/setup.ts";
import { cancelConversation } from "./lifecycle.ts";

let testDb: TestDb;
let tenant_id: string;

beforeAll(async () => {
  testDb = await createTestDb("cancel_turn_race");
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({ slug: "cancel-turn-race", display_name: "Cancel Turn Race" })
    .returning({ id: tenants.id });
  if (!tenant) throw new Error("tenant seed failed");
  tenant_id = tenant.id;
}, TEST_DB_HOOK_TIMEOUT);

afterAll(async () => {
  await testDb.cleanup();
}, TEST_DB_HOOK_TIMEOUT);

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function waitForLockWaiter(): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = await testDb.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((result.rows[0]?.n ?? 0) > 0) return;
    await Bun.sleep(5);
  }
  throw new Error("cancel never waited for the running turn's lock");
}

test("bug #1679: cancelling while the acquired turn appends its user message does not deadlock", async () => {
  const [conversation] = await testDb.db
    .insert(conversations)
    .values({ tenant_id, status: "active", title: "cancel race" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("conversation seed failed");
  const conversation_id = conversation.id;
  const where = and(eq(conversations.tenant_id, tenant_id), eq(conversations.id, conversation_id));

  // The acquired turn appends the user message in one transaction: it inserts the
  // message (the foreign key takes KEY SHARE on the conversation row) and then
  // touches conversations.updated_at (appendMessage in persistence/index.ts).
  const inserted = deferred();
  const touch = deferred();
  const turnAppend = testDb.db.transaction(async (tx) => {
    await tx
      .insert(conversationMessages)
      .values({ tenant_id, conversation_id, role: "user", content: { text: "build it" } });
    inserted.resolve();
    await touch.promise;
    await tx.update(conversations).set({ updated_at: sql`now()` }).where(where);
  });
  turnAppend.catch(() => undefined);

  await inserted.promise;
  const cancel = cancelConversation(tenant_id, conversation_id, null, testDb.db, "system");
  cancel.catch(() => undefined);
  await waitForLockWaiter();
  touch.resolve();

  const [turnResult, cancelResult] = await Promise.allSettled([turnAppend, cancel]);
  const failure = (r: PromiseSettledResult<unknown>) =>
    r.status === "rejected"
      ? String((r.reason as { cause?: { code?: string } })?.cause?.code ?? r.reason)
      : null;
  expect({ turn: failure(turnResult), cancel: failure(cancelResult) }).toEqual({
    turn: null,
    cancel: null,
  });
  expect(cancelResult.status === "fulfilled" ? cancelResult.value?.status : null).toBe("abandoned");

  const [row] = await testDb.db
    .select({ status: conversations.status })
    .from(conversations)
    .where(where);
  expect(row?.status).toBe("abandoned");
}, 30_000);
