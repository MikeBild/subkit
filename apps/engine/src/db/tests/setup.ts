import { setDefaultTimeout } from "bun:test";
import { randomBytes } from "node:crypto";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { localDatabaseUrl } from "../../../../../scripts/lib/local-database-url.ts";
import { tenantWorkSnapshot } from "../../execution/tenant-work.ts";
import { seedBuiltinRolesAndPermissions } from "../../rbac/seed.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { databaseConnectionSettings, databasePoolOptions } from "../connection-options.ts";
import { runMigrations } from "../migrate.ts";
import type { EmbeddedMigration } from "../migrations/embedded.ts";
import * as schema from "../schema/index.ts";

const { Client, Pool } = pg;

export const TEST_DB_HOOK_TIMEOUT = 120_000;
setDefaultTimeout(TEST_DB_HOOK_TIMEOUT);

// Test-only deadlines: a stalled connect or statement must fail with a pg error
// well before the hook timeout instead of hanging silently. Production
// defaults (config/schema.ts database.*) stay untouched.
export const TEST_DB_CONNECT_TIMEOUT_MS = 10_000;
export const TEST_DB_STATEMENT_TIMEOUT_MS = 30_000;
export const TEST_DB_QUERY_TIMEOUT_MS = 45_000;

export function testDbClientOptions(connectionString: string): pg.ClientConfig {
  return {
    connectionString,
    connectionTimeoutMillis: TEST_DB_CONNECT_TIMEOUT_MS,
    statement_timeout: TEST_DB_STATEMENT_TIMEOUT_MS,
    query_timeout: TEST_DB_QUERY_TIMEOUT_MS,
  };
}

function testMigrationPool(url: string): pg.Pool {
  const pool = new Pool(
    databasePoolOptions(
      url,
      {
        ...databaseConnectionSettings(),
        connect_timeout_ms: TEST_DB_CONNECT_TIMEOUT_MS,
        statement_timeout_ms: TEST_DB_STATEMENT_TIMEOUT_MS,
        query_timeout_ms: TEST_DB_QUERY_TIMEOUT_MS,
      },
      true,
    ),
  );
  pool.on("error", () => {});
  return pool;
}

// Per-step deadlines for createTestDb's cleanup. Each is longer than the pg
// deadline of the call it wraps, so a pg error surfaces with the step name.
const CLEANUP_STEP_DEADLINE_MS = {
  "list fixture tenants": 10_000,
  "wait for tenant background work": 30_000,
  "connect admin client": 20_000,
  "end pool": 20_000,
  "terminate backends": 50_000,
  "drop database": 50_000,
  "end admin client": 20_000,
} as const;
type CleanupStep = keyof typeof CLEANUP_STEP_DEADLINE_MS;

export async function boundedStep<T>(
  scope: string,
  step: string,
  deadlineMs: number,
  run: () => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${scope}: ${step} did not finish within ${deadlineMs} ms`)),
      deadlineMs,
    );
  });
  try {
    return await Promise.race([run(), deadline]);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith(`${scope}: ${step} `)) throw err;
    const cause = err instanceof Error ? err.message : String(err);
    throw new Error(`${scope}: ${step} failed: ${cause}`, { cause: err });
  } finally {
    clearTimeout(timer);
  }
}

let _preflightPromise: Promise<void> | null = null;
async function preflightPostgres(adminUrl: string): Promise<void> {
  const probe = new Client({
    connectionString: adminUrl,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await probe.connect();
  } catch (err) {
    const cause = err instanceof Error ? err.message : String(err);
    throw new Error(
      `PostgreSQL is not reachable at ${adminUrl.replace(/\/\/[^@]*@/, "//<credentials>@")} — ` +
        `database-backed tests need it. Run \`bun run compose up\` first, ` +
        `or point DATABASE_URL at a running server.` +
        (cause ? ` (probe error: ${cause})` : ""),
    );
  } finally {
    await probe.end().catch(() => {});
  }
}
function ensurePreflight(adminUrl: string): Promise<void> {
  if (!_preflightPromise) _preflightPromise = preflightPostgres(adminUrl);
  return _preflightPromise;
}

let _orphanSweepPromise: Promise<void> | null = null;
export function owningPidFromTestDbName(datname: string): number | null {
  const parts = datname.split("_");
  if (parts.length < 4) return null;
  const candidate = parts[parts.length - 2] ?? "";
  if (!/^\d+$/.test(candidate)) return null;
  const pid = Number(candidate);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function sweepOrphanTestDatabases(adminUrl: string): Promise<void> {
  const admin = new Client(testDbClientOptions(adminUrl));
  await admin.connect();
  try {
    const { rows } = await admin.query<{ datname: string }>(
      `SELECT datname FROM pg_database
        WHERE datname LIKE 'test\\_%' ESCAPE '\\'
          AND NOT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE pg_stat_activity.datname = pg_database.datname
          )`,
    );
    for (const { datname } of rows) {
      const pid = owningPidFromTestDbName(datname);
      if (pid !== null && isPidAlive(pid)) continue;
      await admin.query(`DROP DATABASE IF EXISTS "${datname}"`).catch(() => {});
    }
  } finally {
    await admin.end().catch(() => {});
  }
}
function ensureOrphanSweep(adminUrl: string): Promise<void> {
  if (!_orphanSweepPromise) _orphanSweepPromise = sweepOrphanTestDatabases(adminUrl);
  return _orphanSweepPromise;
}

function getAdminUrl(): string {
  return localDatabaseUrl(testEnv);
}

function rewriteDbName(url: string, newName: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${newName}`;
  return parsed.toString();
}

export type TestDb = {
  dbName: string;
  url: string;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  cleanup: () => Promise<void>;
};

export function testDatabaseName(label: string, pid: number, nonce: string): string {
  const prefix = "test_";
  const suffix = `_${pid}_${nonce}`;
  const normalizedLabel = label.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return prefix + normalizedLabel.slice(0, 63 - prefix.length - suffix.length) + suffix;
}

export async function createTestDb(
  label: string,
  migrations?: readonly EmbeddedMigration[],
): Promise<TestDb> {
  const dbName = testDatabaseName(label, process.pid, randomBytes(6).toString("hex"));

  const adminUrl = getAdminUrl();
  await ensurePreflight(adminUrl);
  await ensureOrphanSweep(adminUrl);
  const admin = new Client(testDbClientOptions(adminUrl));
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }

  const url = rewriteDbName(adminUrl, dbName);
  const migrationPool = testMigrationPool(url);
  try {
    await runMigrations(drizzle(migrationPool, { schema }), migrations);
  } finally {
    await migrationPool.end();
  }

  const applicationUrl = new URL(url);
  applicationUrl.searchParams.set("options", "-c search_path=subkit,pg_catalog,public");
  const pool = new Pool(testDbClientOptions(applicationUrl.toString()));
  pool.on("error", () => {});

  const db = drizzle(pool, { schema });

  await seedBuiltinRolesAndPermissions(db);

  const cleanup = async () => {
    const scope = `createTestDb cleanup of ${dbName}`;
    const step = <T>(name: CleanupStep, run: () => Promise<T>) =>
      boundedStep(scope, name, CLEANUP_STEP_DEADLINE_MS[name], run);
    // A stalled tenant listing must not keep the database alive: remember the
    // error, still tear down, then report it.
    let stalled: Error | null = null;
    const tenantRows = await step("list fixture tenants", () =>
      db
        .select({ id: schema.tenants.id })
        .from(schema.tenants)
        .catch(() => []),
    ).catch((err: Error) => {
      stalled = err;
      return [];
    });
    await step("wait for tenant background work", () =>
      waitFor(() => tenantRows.every(({ id }) => tenantWorkSnapshot(id).in_flight === 0), {
        tries: 5000,
        sleepMs: 2,
        label: "database fixture tenant background work",
      }),
    );
    const admin2 = new Client(testDbClientOptions(getAdminUrl()));
    admin2.on("error", () => {});
    await step("connect admin client", () => admin2.connect()).catch(async (err) => {
      await admin2.end().catch(() => {});
      throw err;
    });
    try {
      const internalPool = pool as pg.Pool & {
        _clients?: pg.PoolClient[];
        _remove?: (client: pg.PoolClient, callback?: () => void) => void;
        _pulseQueue?: () => void;
      };
      await step("end pool", async () => {
        const endPromise = pool.end().catch(() => {});
        const endedNormally = await Promise.race([
          endPromise.then(() => true),
          new Promise<false>((resolve) => setTimeout(() => resolve(false), 250)),
        ]);
        if (!endedNormally && internalPool._clients && internalPool._remove) {
          for (const client of [...internalPool._clients]) internalPool._remove(client);
          internalPool._pulseQueue?.();
          await endPromise;
        }
      });
      await step("terminate backends", () =>
        admin2.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
          [dbName],
        ),
      );
      await step("drop database", () => admin2.query(`DROP DATABASE IF EXISTS "${dbName}"`));
    } finally {
      await step("end admin client", () => admin2.end());
    }
    if (stalled) throw stalled;
  };

  return { dbName, url: applicationUrl.toString(), pool, db, cleanup };
}
