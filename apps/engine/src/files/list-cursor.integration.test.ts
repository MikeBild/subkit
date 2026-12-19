import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { files, tenants } from "../db/schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../db/tests/setup.ts";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import { listFiles } from "./service/index.ts";

const uuid = createDeterministicUuidFactory(0x1593);
let fixture: TestDb;

beforeAll(async () => {
  fixture = await createTestDb("file_list_cursor");
}, TEST_DB_HOOK_TIMEOUT);
afterAll(async () => {
  if (fixture) await fixture.cleanup();
}, TEST_DB_HOOK_TIMEOUT);

const BASE = "2026-12-19T12:00:00.000000Z";

async function seedTenant(tailOffsetsMicros: readonly number[]) {
  const tenantId = uuid();
  await fixture.db
    .insert(tenants)
    .values({ id: tenantId, slug: tenantId, display_name: "File list cursor fixture" });
  const ids: string[] = [];
  const insert = async (offsetMicros: number, name: string) => {
    const id = uuid();
    ids.push(id);
    await fixture.db.insert(files).values({
      id,
      tenant_id: tenantId,
      filename: name,
      status: "ready",
      storage_uri: `memory://${id}`,
      size_bytes: 1,
      created_at: sql`${BASE}::timestamptz + make_interval(secs => ${offsetMicros}::float8 / 1000000)`,
    });
  };
  for (let i = 0; i < 99; i++) await insert((i + 1) * 1_000_000, `newer-${i}.txt`);
  for (const [i, offset] of tailOffsetsMicros.entries()) await insert(offset, `tail-${i}.txt`);
  return { tenantId, ids };
}

async function collect(tenantId: string) {
  const first = await listFiles(fixture.db, tenantId, { limit: 100 });
  expect(first.entries).toHaveLength(100);
  expect(first.total).toBe(101);
  expect(first.next_cursor).not.toBeNull();
  const second = await listFiles(fixture.db, tenantId, {
    limit: 100,
    cursor: first.next_cursor ?? undefined,
  });
  return { first, second };
}

test("bug #1593: the limit-100 continuation returns the file that shares the 100th file's created_at", async () => {
  const { tenantId, ids } = await seedTenant([0, 0]);
  const { first, second } = await collect(tenantId);
  expect(second.entries).toHaveLength(1);
  expect(second.next_cursor).toBeNull();
  const listed = [...first.entries, ...second.entries].map((e) => e.row.id);
  expect(new Set(listed).size).toBe(101);
  expect([...listed].sort()).toEqual([...ids].sort());
});

test("bug #1593: the continuation returns a file created earlier within the same millisecond", async () => {
  const { tenantId, ids } = await seedTenant([100, 500]);
  const { first, second } = await collect(tenantId);
  expect(second.entries).toHaveLength(1);
  expect(second.next_cursor).toBeNull();
  const listed = [...first.entries, ...second.entries].map((e) => e.row.id);
  expect([...listed].sort()).toEqual([...ids].sort());
});

test("bug #1593: following every continuation lists each file exactly once when many share one timestamp", async () => {
  const tenantId = uuid();
  await fixture.db
    .insert(tenants)
    .values({ id: tenantId, slug: tenantId, display_name: "File list tie fixture" });
  const ids: string[] = [];
  for (let i = 0; i < 7; i++) {
    const id = uuid();
    ids.push(id);
    await fixture.db.insert(files).values({
      id,
      tenant_id: tenantId,
      filename: `same-${i}.txt`,
      status: "ready",
      storage_uri: `memory://${id}`,
      size_bytes: 1,
      created_at: sql`${BASE}::timestamptz`,
    });
  }
  const listed: string[] = [];
  let cursor: string | undefined;
  for (let pageNo = 0; pageNo < 10; pageNo++) {
    const page = await listFiles(fixture.db, tenantId, { limit: 3, cursor });
    listed.push(...page.entries.map((e) => e.row.id));
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  expect(listed).toHaveLength(7);
  expect([...listed].sort()).toEqual([...ids].sort());
});

test("a legacy ISO cursor still continues with older files", async () => {
  const { tenantId } = await seedTenant([0]);
  const page = await listFiles(fixture.db, tenantId, {
    limit: 100,
    cursor: "2026-12-19T12:00:50.000Z",
  });
  expect(page.entries).toHaveLength(50);
  expect(page.entries.map((e) => e.row.filename)).toContain("tail-0.txt");
});
