import { expect, test } from "bun:test";
import { configureHostedPolicyForTests } from "../../test-helpers/hosted-policy.ts";
import { runMigrations } from "../migrate.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const DROP_TAG = "0058_drop_tenant_llm_columns";
const TOMBSTONE_SLUG = "00000000-0000-4000-8000-000000000058";

function migrationsBeforeDrop() {
  const drop = EMBEDDED_MIGRATIONS.find((migration) => migration.tag === DROP_TAG);
  if (!drop) throw new Error("legacy model column migration is missing");
  return EMBEDDED_MIGRATIONS.filter((migration) => migration.idx < drop.idx);
}

async function legacyColumns(ctx: TestDb): Promise<string[]> {
  const { rows } = await ctx.pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'subkit' AND table_name = 'tenants'
        AND column_name IN ('llm_primary', 'llm_fallback')
      ORDER BY column_name`,
  );
  return rows.map((row) => row.column_name);
}

async function dropApplied(ctx: TestDb): Promise<boolean> {
  const { rows } = await ctx.pool.query(
    `SELECT 1 FROM subkit.__drizzle_migrations WHERE tag = $1`,
    [DROP_TAG],
  );
  return rows.length > 0;
}

async function usageBytes(ctx: TestDb, tenantId: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ logical_bytes: string }>(
    `SELECT logical_bytes::text FROM subkit.hosted_tenant_usage WHERE tenant_id = $1`,
    [tenantId],
  );
  return Number(rows[0]?.logical_bytes);
}

async function ownerIdentity(ctx: TestDb, subject: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ id: string }>(
    `INSERT INTO auth_identities (issuer_url, subject, email)
     VALUES ('https://identity.example', $1, $1 || '@example.test') RETURNING id`,
    [subject],
  );
  return rows[0]?.id ?? "";
}

function bytes(...values: string[]): number {
  return values.reduce((sum, value) => sum + Buffer.byteLength(value, "utf8"), 0);
}

test(
  "the upgrade refuses to start while a workspace still carries a legacy model and drops nothing",
  async () => {
    const baseline = migrationsBeforeDrop();
    const ctx = await createTestDb("tenant_llm_columns_guard", baseline);
    try {
      await ctx.pool.query(
        `INSERT INTO tenants (slug, display_name, llm_primary) VALUES ('legacy-primary', 'Primary', 'gpt-legacy')`,
      );
      await ctx.pool.query(
        `INSERT INTO tenants (slug, display_name, llm_fallback) VALUES ('legacy-fallback', 'Fallback', 'claude-legacy')`,
      );
      await ctx.pool.query(
        `INSERT INTO tenants (slug, display_name, llm_primary, llm_fallback) VALUES ('legacy-empty', 'Empty', '', NULL)`,
      );

      const failure = await runMigrations(ctx.db).then(
        () => null,
        (error: unknown) => error,
      );
      const message = String(
        (failure as { cause?: { message?: string } } | null)?.cause?.message ??
          (failure as Error | null)?.message,
      );
      expect(failure).not.toBeNull();
      expect(message).toContain("legacy-fallback, legacy-primary");
      expect(message).not.toContain("legacy-empty");
      expect(message).toContain("Settings › AI");
      expect(message).toContain("set both columns to NULL");
      expect(await legacyColumns(ctx)).toEqual(["llm_fallback", "llm_primary"]);
      expect(await dropApplied(ctx)).toBe(false);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);

test(
  "with no legacy model left the upgrade drops both columns and keeps hosted usage consistent",
  async () => {
    const baseline = migrationsBeforeDrop();
    const ctx = await createTestDb("tenant_llm_columns_drop", baseline);
    try {
      await configureHostedPolicyForTests(ctx.db, ctx.url);
      const live = await ctx.pool.query<{ id: string }>(
        `INSERT INTO tenants (slug, display_name, origin, owner_identity_id, timezone)
         VALUES ('hosted-live', 'Hosted Live', 'self_service', $1, 'Europe/Berlin') RETURNING id`,
        [await ownerIdentity(ctx, "hosted-live")],
      );
      const erased = await ctx.pool.query<{ id: string }>(
        `INSERT INTO tenants (slug, display_name, origin, owner_identity_id, status, deletion_requested_at, deletion_scheduled_for, deleted_at, timezone, llm_primary, llm_fallback)
         VALUES ($1, 'Deleted workspace', 'self_service', $2, 'pending_deletion', now() - interval '31 days', now() - interval '1 day', now(), 'UTC', '', NULL) RETURNING id`,
        [TOMBSTONE_SLUG, await ownerIdentity(ctx, "hosted-erased")],
      );
      const liveId = live.rows[0]?.id ?? "";
      const erasedId = erased.rows[0]?.id ?? "";
      const liveBefore = await usageBytes(ctx, liveId);
      const erasedBefore = await usageBytes(ctx, erasedId);
      expect(liveBefore).toBeGreaterThanOrEqual(
        bytes("hosted-live", "Hosted Live", "Europe/Berlin"),
      );
      expect(erasedBefore).toBeGreaterThanOrEqual(
        bytes(TOMBSTONE_SLUG, "Deleted workspace", "UTC"),
      );

      expect(await runMigrations(ctx.db)).toMatchObject({
        applied: EMBEDDED_MIGRATIONS.length - baseline.length,
      });

      expect(await legacyColumns(ctx)).toEqual([]);
      expect(await dropApplied(ctx)).toBe(true);
      expect(await usageBytes(ctx, liveId)).toBe(liveBefore);
      expect(await usageBytes(ctx, erasedId)).toBe(
        erasedBefore - bytes(TOMBSTONE_SLUG, "Deleted workspace", "UTC"),
      );

      await ctx.pool.query(
        `UPDATE tenants SET display_name = 'Hosted Live Renamed' WHERE id = $1`,
        [liveId],
      );
      expect(await usageBytes(ctx, liveId)).toBe(liveBefore + bytes(" Renamed"));
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
