import { afterAll, beforeAll, expect, test } from "bun:test";
import pg from "pg";
import { getConstructionPlans, getRollbackPlans, PgBoss } from "pg-boss";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";

const schema = "pgboss_upgrade_contract";

let fixture: TestDb;
let admin: pg.Client;

beforeAll(async () => {
  fixture = await createTestDb("pgboss_upgrade");
  admin = new pg.Client({ connectionString: fixture.url });
  await admin.connect();
});

afterAll(async () => {
  await admin?.end();
  await fixture?.cleanup();
});

async function queueColumns(): Promise<string[]> {
  const result = await admin.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'queue'
      ORDER BY ordinal_position`,
    [schema],
  );
  return result.rows.map((row) => row.column_name);
}

test("upgrades a version 46 queue schema and continues processing jobs", async () => {
  await admin.query(getConstructionPlans(schema));
  const currentColumns = await queueColumns();

  await admin.query(getRollbackPlans(schema, 48));
  await admin.query(getRollbackPlans(schema, 47));
  expect((await admin.query(`SELECT version FROM ${schema}.version`)).rows).toEqual([
    { version: 46 },
  ]);
  expect(await queueColumns()).not.toEqual(currentColumns);

  const boss = new PgBoss({
    connectionString: fixture.url,
    schema,
    schedule: false,
    supervise: false,
    useListenNotify: false,
  });
  try {
    await boss.start();
    expect(await boss.schemaVersion()).toBe(48);
    expect((await queueColumns()).sort()).toEqual(currentColumns.sort());

    await boss.createQueue("upgrade-contract");
    const id = await boss.send("upgrade-contract", { upgraded: true });
    const jobs = await boss.fetch<{ upgraded: boolean }>("upgrade-contract");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id, data: { upgraded: true } });
    await boss.complete(
      "upgrade-contract",
      jobs.map((job) => job.id),
    );
  } finally {
    await boss.stop({ graceful: false, close: true });
  }
});
