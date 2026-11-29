import { sql } from "drizzle-orm";
import type { Executor } from "./client.ts";

export async function lockAndCheckFreshVaultDatabase(tx: Executor): Promise<boolean> {
  await tx.execute(sql`
    SELECT pg_advisory_xact_lock(hashtextextended('subkit.master-key.first-boot', 0))
    WHERE to_regclass('subkit.__drizzle_migrations') IS NULL
  `);
  const result = await tx.execute<{ fresh: boolean }>(sql`
        SELECT NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'subkit' AND c.relkind IN ('r', 'p')
        ) AND to_regclass('drizzle.__drizzle_migrations') IS NULL AS fresh
      `);
  return result.rows[0]?.fresh === true;
}
