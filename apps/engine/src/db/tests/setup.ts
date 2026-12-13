import { setDefaultTimeout } from "bun:test";
import { randomBytes } from "node:crypto";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { localDatabaseUrl } from "../../../../../scripts/lib/local-database-url.ts";
import { tenantWorkSnapshot } from "../../execution/tenant-work.ts";
import { seedBuiltinRolesAndPermissions } from "../../rbac/seed.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { createMigrationDbFromUrl } from "../client.ts";
import { runMigrations } from "../migrate.ts";
import type { EmbeddedMigration } from "../migrations/embedded.ts";
import * as schema from "../schema/index.ts";

const { Client, Pool } = pg;

export const TEST_DB_HOOK_TIMEOUT = 120_000;
setDefaultTimeout(TEST_DB_HOOK_TIMEOUT);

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
  const admin = new Client({ connectionString: adminUrl });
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
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }

  const url = rewriteDbName(adminUrl, dbName);
  const migration = createMigrationDbFromUrl(url);
  try {
    await runMigrations(migration.db, migrations);
  } finally {
    await migration.pool.end();
  }

  const applicationUrl = new URL(url);
  applicationUrl.searchParams.set("options", "-c search_path=subkit,pg_catalog,public");
  const pool = new Pool({ connectionString: applicationUrl.toString() });
  pool.on("error", () => {});

  const db = drizzle(pool, { schema });

  await seedBuiltinRolesAndPermissions(db);

  const cleanup = async () => {
    const tenantRows = await db
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .catch(() => []);
    await waitFor(() => tenantRows.every(({ id }) => tenantWorkSnapshot(id).in_flight === 0), {
      tries: 5000,
      sleepMs: 2,
      label: "database fixture tenant background work",
    });
    const admin2 = new Client({ connectionString: getAdminUrl() });
    await admin2.connect();
    try {
      const internalPool = pool as pg.Pool & {
        _clients?: pg.PoolClient[];
        _remove?: (client: pg.PoolClient, callback?: () => void) => void;
        _pulseQueue?: () => void;
      };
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
      await admin2.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [dbName],
      );
      await admin2.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    } finally {
      await admin2.end();
    }
  };

  return { dbName, url: applicationUrl.toString(), pool, db, cleanup };
}
