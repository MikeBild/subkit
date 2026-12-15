import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { conversations, tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { openConversationsForWorkflow } from "./open-conversations.ts";

const skip = testEnv.REQUIRES_PG === "0";

const owner = "00000000-0000-0000-0000-0000000000aa";
const otherOwner = "00000000-0000-0000-0000-0000000000bb";
const workflow = "11111111-1111-4111-8111-111111111111";
const otherWorkflow = "22222222-2222-4222-8222-222222222222";

let testDb: TestDb;
let tenantId: string;
const ids: Record<string, string> = {};

async function seed(
  key: string,
  values: {
    owner_id: string;
    target_workflow_id: string | null;
    status: "active" | "awaiting_input" | "committed" | "abandoned";
    updated_at: Date;
    draft?: unknown;
  },
): Promise<void> {
  const [row] = await testDb.db
    .insert(conversations)
    .values({ tenant_id: tenantId, title: key, ...values })
    .returning({ id: conversations.id });
  ids[key] = row!.id;
}

beforeAll(async () => {
  if (skip) return;
  testDb = await createTestDb("open-conversations");
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({ slug: "open-conversations", display_name: "Open conversations" })
    .returning();
  tenantId = tenant!.id;
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 15, 8, minute));
  await seed("waiting", {
    owner_id: owner,
    target_workflow_id: workflow,
    status: "awaiting_input",
    updated_at: at(30),
  });
  await seed("active", {
    owner_id: owner,
    target_workflow_id: workflow,
    status: "active",
    updated_at: at(10),
  });
  await seed("committed", {
    owner_id: owner,
    target_workflow_id: workflow,
    status: "committed",
    updated_at: at(40),
  });
  await seed("abandoned", {
    owner_id: owner,
    target_workflow_id: workflow,
    status: "abandoned",
    updated_at: at(41),
  });
  await seed("other-owner", {
    owner_id: otherOwner,
    target_workflow_id: workflow,
    status: "active",
    updated_at: at(42),
  });
  await seed("other-workflow", {
    owner_id: owner,
    target_workflow_id: otherWorkflow,
    status: "active",
    updated_at: at(43),
  });
  await seed("task-run", {
    owner_id: owner,
    target_workflow_id: workflow,
    status: "active",
    updated_at: at(44),
    draft: { session: { task_run: { task_id: workflow } } },
  });
}, 120_000);

afterAll(async () => {
  if (!skip && testDb?.cleanup) await testDb.cleanup();
}, 30_000);

describe.skipIf(skip)("openConversationsForWorkflow", () => {
  test("returns only the owner's open chats about that workflow, newest first", async () => {
    const open = await openConversationsForWorkflow(testDb.db, {
      tenant_id: tenantId,
      owner_id: owner,
      workflow_id: workflow,
    });
    expect(open.map((row) => row.conversation_id)).toEqual([ids.waiting!, ids.active!]);
    expect(open[0]).toMatchObject({ title: "waiting", status: "awaiting_input" });
    expect(open[0]?.updated_at).toBe("2026-12-15T08:30:00.000Z");
  });

  test("respects the limit and finds nothing for a workflow without an open chat", async () => {
    const one = await openConversationsForWorkflow(testDb.db, {
      tenant_id: tenantId,
      owner_id: owner,
      workflow_id: workflow,
      limit: 1,
    });
    expect(one.map((row) => row.conversation_id)).toEqual([ids.waiting!]);
    const none = await openConversationsForWorkflow(testDb.db, {
      tenant_id: tenantId,
      owner_id: otherOwner,
      workflow_id: otherWorkflow,
    });
    expect(none).toEqual([]);
  });
});
