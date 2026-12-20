import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer, type Server, type Socket } from "node:net";
import pg from "pg";
import { localDatabaseUrl } from "../../../../../scripts/lib/local-database-url.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import {
  createTestDb,
  TEST_DB_CONNECT_TIMEOUT_MS,
  TEST_DB_HOOK_TIMEOUT,
  type TestDb,
  testDbClientOptions,
} from "./setup.ts";

let ctx: TestDb;

beforeAll(async () => {
  ctx = await createTestDb("stall-timeouts");
});

afterAll(async () => {
  await ctx?.cleanup();
});

async function databaseExists(dbName: string): Promise<boolean> {
  const admin = new pg.Client({
    connectionString: localDatabaseUrl(testEnv),
    connectionTimeoutMillis: 10_000,
  });
  await admin.connect();
  try {
    const { rows } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    return rows.length > 0;
  } finally {
    await admin.end();
  }
}

test("bug #1613: the test pool bounds every statement well under the hook timeout", async () => {
  const { rows } = await ctx.pool.query<{ ms: string }>(
    "SELECT setting AS ms FROM pg_settings WHERE name = 'statement_timeout'",
  );
  const statementTimeoutMs = Number(rows[0]?.ms);
  expect(statementTimeoutMs).toBeGreaterThan(0);
  expect(statementTimeoutMs).toBeLessThan(TEST_DB_HOOK_TIMEOUT / 2);
  const options = ctx.pool.options as pg.PoolConfig & { query_timeout?: number };
  expect(options.connectionTimeoutMillis).toBeGreaterThan(0);
  expect(options.connectionTimeoutMillis).toBeLessThan(TEST_DB_HOOK_TIMEOUT / 2);
  expect(options.query_timeout).toBeGreaterThan(0);
  expect(options.query_timeout).toBeLessThan(TEST_DB_HOOK_TIMEOUT / 2);
});

test(
  "bug #1613: a stalled cleanup step fails fast, names the step and still drops the database",
  async () => {
    const tmp = await createTestDb("stall-cleanup");
    const locker = new pg.Client({ connectionString: tmp.url, connectionTimeoutMillis: 10_000 });
    locker.on("error", () => {});
    await locker.connect();
    await locker.query("BEGIN");
    await locker.query("LOCK TABLE subkit.tenants IN ACCESS EXCLUSIVE MODE");
    const startedAt = performance.now();
    try {
      await expect(tmp.cleanup()).rejects.toThrow(
        new RegExp(`cleanup of ${tmp.dbName}: list fixture tenants did not finish within \\d+ ms`),
      );
    } finally {
      await locker.end().catch(() => {});
    }
    expect(performance.now() - startedAt).toBeLessThan(TEST_DB_HOOK_TIMEOUT / 3);
    expect(await databaseExists(tmp.dbName)).toBe(false);
  },
  TEST_DB_HOOK_TIMEOUT / 2,
);

test(
  "bug #1613: test DB clients give up on a server that accepts but never answers",
  async () => {
    const sockets: Socket[] = [];
    const silent: Server = createServer((socket) => {
      sockets.push(socket);
    });
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const address = silent.address();
    if (!address || typeof address === "string") throw new Error("silent server has no port");
    const client = new pg.Client(
      testDbClientOptions(`postgres://user:secret@127.0.0.1:${address.port}/stalled`),
    );
    client.on("error", () => {});
    const startedAt = performance.now();
    try {
      await expect(client.connect()).rejects.toThrow(/timeout/i);
    } finally {
      await client.end().catch(() => {});
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => silent.close(() => resolve()));
    }
    expect(performance.now() - startedAt).toBeLessThan(TEST_DB_CONNECT_TIMEOUT_MS + 5_000);
  },
  TEST_DB_HOOK_TIMEOUT / 2,
);
