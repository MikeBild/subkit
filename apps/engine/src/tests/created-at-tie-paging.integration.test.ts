import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  conversations,
  discoveryArtifacts,
  discoveryRuns,
  mcpTasks,
  notificationDeliveries,
  systemAccounts,
  tenants,
  users,
  workflows,
} from "../db/schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../db/tests/setup.ts";
import { listDiscoveryArtifacts, listDiscoveryRuns } from "../discovery/service.ts";
import { listSystemAccounts, listUsers } from "../identity/service.ts";
import { listMcpTasks } from "../mcp/tasks/store.ts";
import { listRecentDeliveries } from "../notifications/admin/deliveries.ts";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import { listWorkflowSummaries } from "../workflows/service.ts";

const uuid = createDeterministicUuidFactory(0x1772);
const created_at = new Date("2026-12-19T12:00:00.000Z");
const tenant_id = uuid();
const run_id = uuid();
const conversation_id = uuid();
const ids = Array.from({ length: 101 }, () => uuid());
const newestFirst = ids.toSorted().reverse();
let fixture: TestDb;

beforeAll(async () => {
  fixture = await createTestDb("created_at_tie_paging");
  const { db } = fixture;
  const tied = ids.map((id) => ({ id, tenant_id, created_at }));
  await db.insert(tenants).values({ id: tenant_id, slug: "ties", display_name: "Ties" });
  await db
    .insert(users)
    .values(tied.map((row) => ({ ...row, email: `${row.id}@example.test`, role_id: uuid() })));
  await db.insert(systemAccounts).values(tied.map((row) => ({ ...row, name: row.id })));
  await db.insert(discoveryRuns).values(tied);
  await db.insert(discoveryRuns).values({
    id: run_id,
    tenant_id,
    status: "completed",
    created_at: new Date(created_at.getTime() - 1_000),
  });
  await db.insert(discoveryArtifacts).values(
    tied.map((row) => ({
      ...row,
      run_id,
      kind: "skill" as const,
      title: row.id,
      draft: {},
      evidence: { file_ids: [], excerpts: [] },
    })),
  );
  await db
    .insert(notificationDeliveries)
    .values(tied.map((row) => ({ ...row, event_type: "tie", severity: "info", status: "sent" })));
  await db.insert(conversations).values({ id: conversation_id, tenant_id, status: "active" });
  await db
    .insert(mcpTasks)
    .values(tied.map((row) => ({ ...row, conversation_id, turn_seq: 1, kind: "start" as const })));
  await db
    .insert(workflows)
    .values(
      tied.map((row) => ({ ...row, slug: row.id, name: row.id, lifecycle: "active" as const })),
    );
}, TEST_DB_HOOK_TIMEOUT);

afterAll(async () => {
  if (fixture) await fixture.cleanup();
}, TEST_DB_HOOK_TIMEOUT);

type Page = { limit: number; offset: number };
type ReadPage = (page: Page) => Promise<ReadonlyArray<{ id: string }>>;

const lists: ReadonlyArray<readonly [string, ReadPage]> = [
  ["users", (page) => listUsers(tenant_id, page, fixture.db)],
  ["system accounts", (page) => listSystemAccounts(tenant_id, page, fixture.db)],
  [
    "discovery runs",
    (page) => listDiscoveryRuns({ tenant_id, status: "pending", ...page }, fixture.db),
  ],
  [
    "discovery artifacts",
    (page) => listDiscoveryArtifacts({ tenant_id, run_id, ...page }, fixture.db),
  ],
  ["notification deliveries", (page) => listRecentDeliveries(fixture.db, tenant_id, page)],
  ["MCP tasks", (page) => listMcpTasks(tenant_id, fixture.db, page)],
  [
    "workflow summaries",
    async (page) => (await listWorkflowSummaries(tenant_id, page, fixture.db)).rows,
  ],
];

test.each(lists)(
  "bug #1772: paging %s lists rows that share a created_at exactly once",
  async (_name, read) => {
    const listed: string[] = [];
    for (let offset = 0; offset < ids.length; offset += 10)
      listed.push(...(await read({ limit: 10, offset })).map((row) => row.id));
    expect(new Set(listed).size).toBe(ids.length);
    expect(listed).toEqual(newestFirst);
  },
);
