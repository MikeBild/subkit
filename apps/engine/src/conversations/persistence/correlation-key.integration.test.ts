import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { conversations, tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { createConversation } from "../service/create.ts";
import {
  CorrelationKeyTakenError,
  conversationByCorrelationKey,
  isCorrelationKeyViolation,
} from "./open-conversations.ts";

const skip = testEnv.REQUIRES_PG === "0";

const owner = "00000000-0000-0000-0000-0000000000c1";
const otherOwner = "00000000-0000-0000-0000-0000000000c2";
const workflow = "33333333-3333-4333-8333-333333333333";

type Status = "active" | "awaiting_input" | "committed" | "abandoned";

let testDb: TestDb;
let tenantId: string;
let otherTenantId: string;

async function insert(values: {
  correlation_key: string | null;
  status?: Status;
  owner_id?: string;
  tenant_id?: string;
}) {
  const [row] = await testDb.db
    .insert(conversations)
    .values({
      tenant_id: values.tenant_id ?? tenantId,
      owner_id: values.owner_id ?? owner,
      status: values.status ?? "active",
      target_workflow_id: workflow,
      correlation_key: values.correlation_key,
    })
    .returning({ id: conversations.id });
  return row!.id;
}

async function insertError(values: Parameters<typeof insert>[0]): Promise<unknown> {
  try {
    await insert(values);
    return null;
  } catch (error) {
    return error;
  }
}

beforeAll(async () => {
  if (skip) return;
  await ensureTestConfig();
  testDb = await createTestDb("correlation-key");
  const [tenant, other] = await testDb.db
    .insert(tenants)
    .values([
      { slug: "correlation-key", display_name: "Correlation key" },
      { slug: "correlation-key-other", display_name: "Correlation key other" },
    ])
    .returning();
  tenantId = tenant!.id;
  otherTenantId = other!.id;
}, 120_000);

afterAll(async () => {
  if (!skip && testDb?.cleanup) await testDb.cleanup();
}, 30_000);

describe.skipIf(skip)("the correlation key index", () => {
  test("the index is unique and partial on the key and every status but abandoned", async () => {
    const result = await testDb.db.execute(
      sql`SELECT indexdef FROM pg_indexes WHERE indexname = 'conversations_owner_correlation_key'`,
    );
    const definition = String((result.rows[0] as { indexdef?: string } | undefined)?.indexdef);
    expect(definition).toContain("CREATE UNIQUE INDEX");
    expect(definition).toContain("(tenant_id, owner_id, correlation_key)");
    expect(definition).toContain("correlation_key IS NOT NULL");
    expect(definition).toContain("'abandoned'");
  });

  test("a second open conversation with the same key is rejected and recognised", async () => {
    await insert({ correlation_key: "dup-open" });
    const error = await insertError({ correlation_key: "dup-open", status: "awaiting_input" });
    expect(error).not.toBeNull();
    expect(isCorrelationKeyViolation(error)).toBe(true);
  });

  test("a committed conversation keeps its key, because it can be continued", async () => {
    await insert({ correlation_key: "dup-committed", status: "committed" });
    expect(isCorrelationKeyViolation(await insertError({ correlation_key: "dup-committed" }))).toBe(
      true,
    );
  });

  test("an abandoned conversation frees its key", async () => {
    await insert({ correlation_key: "freed", status: "abandoned" });
    await insert({ correlation_key: "freed", status: "abandoned" });
    expect(await insertError({ correlation_key: "freed" })).toBeNull();
  });

  test("abandoning the holder lets the key move to a new conversation", async () => {
    const first = await insert({ correlation_key: "moves" });
    await testDb.db.execute(
      sql`UPDATE conversations SET status = 'abandoned' WHERE id = ${first}::uuid`,
    );
    expect(await insertError({ correlation_key: "moves" })).toBeNull();
  });

  test("keys are scoped to one owner in one workspace; empty keys never collide", async () => {
    await insert({ correlation_key: "scoped" });
    expect(await insertError({ correlation_key: "scoped", owner_id: otherOwner })).toBeNull();
    expect(await insertError({ correlation_key: "scoped", tenant_id: otherTenantId })).toBeNull();
    expect(await insertError({ correlation_key: null })).toBeNull();
    expect(await insertError({ correlation_key: null })).toBeNull();
  });

  test("keys are compared exactly, so case matters", async () => {
    await insert({ correlation_key: "Case" });
    expect(await insertError({ correlation_key: "case" })).toBeNull();
  });

  test("other errors are not mistaken for a key conflict", async () => {
    expect(isCorrelationKeyViolation(new Error("boom"))).toBe(false);
    expect(isCorrelationKeyViolation({ code: "23505", constraint: "conversations_pkey" })).toBe(
      false,
    );
    expect(isCorrelationKeyViolation(null)).toBe(false);
    expect(
      isCorrelationKeyViolation({
        cause: { code: "23505", constraint: "conversations_owner_correlation_key" },
      }),
    ).toBe(true);
  });
});

describe.skipIf(skip)("conversationByCorrelationKey", () => {
  test("finds the holder in any status but abandoned, only for its owner and workspace", async () => {
    const committed = await insert({ correlation_key: "lookup", status: "committed" });
    await insert({ correlation_key: "lookup", status: "abandoned" });
    const found = await conversationByCorrelationKey(testDb.db, {
      tenant_id: tenantId,
      owner_id: owner,
      correlation_key: "lookup",
    });
    expect(found).toEqual({
      conversation_id: committed,
      title: null,
      status: "committed",
      target_workflow_id: workflow,
      target_connector_id: null,
    });
    expect(
      await conversationByCorrelationKey(testDb.db, {
        tenant_id: tenantId,
        owner_id: otherOwner,
        correlation_key: "lookup",
      }),
    ).toBeNull();
    expect(
      await conversationByCorrelationKey(testDb.db, {
        tenant_id: otherTenantId,
        owner_id: owner,
        correlation_key: "lookup",
      }),
    ).toBeNull();
  });

  test("an abandoned-only key finds nothing", async () => {
    await insert({ correlation_key: "gone", status: "abandoned" });
    expect(
      await conversationByCorrelationKey(testDb.db, {
        tenant_id: tenantId,
        owner_id: owner,
        correlation_key: "gone",
      }),
    ).toBeNull();
  });
});

describe.skipIf(skip)("createConversation with a correlation key", () => {
  test("stores the key and refuses a second holder with a typed error", async () => {
    const created = await createConversation(
      { tenant_id: tenantId, actor_id: owner, correlation_key: "created" },
      testDb.db,
    );
    expect(created.conversation.correlation_key).toBe("created");
    await expect(
      createConversation(
        { tenant_id: tenantId, actor_id: owner, correlation_key: "created" },
        testDb.db,
      ),
    ).rejects.toBeInstanceOf(CorrelationKeyTakenError);
  });

  test("concurrent creates with one key leave exactly one conversation", async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        createConversation(
          { tenant_id: tenantId, actor_id: owner, correlation_key: "race" },
          testDb.db,
        ),
      ),
    );
    const won = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const lost = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(won).toHaveLength(1);
    for (const outcome of lost)
      expect((outcome as PromiseRejectedResult).reason).toBeInstanceOf(CorrelationKeyTakenError);
    const rows = await testDb.db.execute(
      sql`SELECT count(*)::int AS n FROM conversations WHERE correlation_key = 'race'`,
    );
    expect((rows.rows[0] as { n: number }).n).toBe(1);
  });

  test("without a key, creates never collide", async () => {
    const a = await createConversation({ tenant_id: tenantId, actor_id: owner }, testDb.db);
    const b = await createConversation({ tenant_id: tenantId, actor_id: owner }, testDb.db);
    expect(a.conversation.id).not.toBe(b.conversation.id);
    expect(a.conversation.correlation_key).toBeNull();
  });
});
