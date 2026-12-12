import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tenants } from "../../../db/schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../../../db/tests/setup.ts";
import { PgChatState, pruneExpiredChatState } from "./state.ts";

let testDb: TestDb;
let tenantA: string;
let tenantB: string;

beforeAll(async () => {
  testDb = await createTestDb("chat_sdk_state");
  const rows = await testDb.db
    .insert(tenants)
    .values([
      { slug: "state-a", display_name: "State A" },
      { slug: "state-b", display_name: "State B" },
    ])
    .returning({ id: tenants.id });
  tenantA = rows[0]?.id ?? "";
  tenantB = rows[1]?.id ?? "";
}, TEST_DB_HOOK_TIMEOUT);

afterAll(async () => {
  await testDb?.cleanup();
}, TEST_DB_HOOK_TIMEOUT);

const state = (tenant_id: string, scope = "workspace-1", now = Date.now) =>
  new PgChatState(testDb.db, { tenant_id, scope }, now);

describe("PgChatState tenant isolation", () => {
  test("values, lists and subscriptions never cross tenants or scopes", async () => {
    const a = state(tenantA);
    const b = state(tenantB);
    const otherScope = state(tenantA, "workspace-2");

    await a.set("cache:thread", { owner: "a" });
    await a.appendToList("history", { n: 1 });
    await a.subscribe("slack:C1:1.0");

    expect(await a.get("cache:thread")).toEqual({ owner: "a" });
    expect(await b.get("cache:thread")).toBeNull();
    expect(await otherScope.get("cache:thread")).toBeNull();
    expect(await b.getList("history")).toEqual([]);
    expect(await b.isSubscribed("slack:C1:1.0")).toBe(false);
    expect(await a.isSubscribed("slack:C1:1.0")).toBe(true);

    await b.set("cache:thread", { owner: "b" });
    await b.delete("cache:thread");
    expect(await a.get("cache:thread")).toEqual({ owner: "a" });
  });

  test("a lock held by one tenant does not block or release the same thread elsewhere", async () => {
    const a = state(tenantA);
    const b = state(tenantB);
    const lockA = await a.acquireLock("slack:C1:2.0", 30_000);
    expect(lockA).not.toBeNull();
    expect(await a.acquireLock("slack:C1:2.0", 30_000)).toBeNull();

    const lockB = await b.acquireLock("slack:C1:2.0", 30_000);
    expect(lockB).not.toBeNull();
    if (!lockA || !lockB) throw new Error("locks expected");

    await b.releaseLock({ ...lockA, token: lockB.token });
    expect(await a.acquireLock("slack:C1:2.0", 30_000)).toBeNull();
    await a.releaseLock(lockA);
    expect(await a.acquireLock("slack:C1:2.0", 30_000)).not.toBeNull();
  });

  test("setIfNotExists only replaces an expired entry and prune removes expired rows", async () => {
    let clock = 1_000_000;
    const a = state(tenantA, "expiry", () => clock);
    expect(await a.setIfNotExists("dedup:1", true, 1_000)).toBe(true);
    expect(await a.setIfNotExists("dedup:1", true, 1_000)).toBe(false);
    clock += 5_000;
    expect(await a.setIfNotExists("dedup:1", true, 1_000)).toBe(true);
    await a.set("short", 1, 10);
    expect(await pruneExpiredChatState(testDb.db, new Date(clock + 60_000))).toBeGreaterThan(0);
    expect(await state(tenantA, "expiry").get("short")).toBeNull();
  });

  test("queues are per tenant", async () => {
    const a = state(tenantA);
    const b = state(tenantB);
    await a.enqueue(
      "slack:C9:1.0",
      { message: { id: "m1" }, enqueuedAt: 1, expiresAt: 60_001 } as never,
      10,
    );
    expect(await b.queueDepth("slack:C9:1.0")).toBe(0);
    expect(await a.queueDepth("slack:C9:1.0")).toBe(1);
    expect(await b.dequeue("slack:C9:1.0")).toBeNull();
    expect(await a.dequeue("slack:C9:1.0")).not.toBeNull();
  });
});
