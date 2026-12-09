import { expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { readPushPreference } from "../../identity/setup-preferences.ts";
import { spendWorkspace } from "../../llm/accounting/spend.ts";
import { runMigrations } from "../migrate.ts";
import { tenants } from "../schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const UNSET_TAG = "0054_tenant_timezone_unset";
const UNKNOWN_USER = "00000000-0000-4000-8000-000000000054";

test(
  "the migration unsets the stored UTC default and keeps every other zone",
  async () => {
    const unset = EMBEDDED_MIGRATIONS.find((migration) => migration.tag === UNSET_TAG);
    if (!unset) throw new Error("time zone migration is missing");
    const baseline = EMBEDDED_MIGRATIONS.filter((migration) => migration.idx < unset.idx);
    const ctx = await createTestDb("tenant_timezone_backfill", baseline);
    try {
      await ctx.pool.query(
        `INSERT INTO tenants (slug, display_name) VALUES ('tz-default', 'Default')`,
      );
      await ctx.pool.query(
        `INSERT INTO tenants (slug, display_name, timezone) VALUES ('tz-berlin', 'Berlin', 'Europe/Berlin')`,
      );

      expect(await runMigrations(ctx.db)).toMatchObject({
        applied: EMBEDDED_MIGRATIONS.length - baseline.length,
      });

      const { rows } = await ctx.pool.query(
        "SELECT slug, timezone FROM tenants WHERE slug LIKE 'tz-%' ORDER BY slug",
      );
      expect(rows).toEqual([
        { slug: "tz-berlin", timezone: "Europe/Berlin" },
        { slug: "tz-default", timezone: null },
      ]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);

test(
  "a new workspace has no time zone until someone chooses one",
  async () => {
    const ctx = await createTestDb("tenant_timezone_unset");
    try {
      const [fresh] = await ctx.db
        .insert(tenants)
        .values({ slug: "tenant-timezone-fresh", display_name: "Fresh" })
        .returning({ id: tenants.id, timezone: tenants.timezone });
      expect(fresh?.timezone).toBeNull();
      const [chosen] = await ctx.db
        .insert(tenants)
        .values({ slug: "tenant-timezone-chosen", display_name: "Chosen", timezone: "UTC" })
        .returning({ id: tenants.id });
      const [kept] = await ctx.db
        .select({ timezone: tenants.timezone })
        .from(tenants)
        .where(eq(tenants.id, chosen?.id ?? ""));
      expect(kept?.timezone).toBe("UTC");
      const columns = await ctx.db.execute(sql`
        SELECT is_nullable, column_default
          FROM information_schema.columns
         WHERE table_schema = 'subkit'
           AND table_name = 'tenants'
           AND column_name = 'timezone'
      `);
      expect(
        (columns as unknown as { rows: { is_nullable: string; column_default: string | null }[] })
          .rows,
      ).toEqual([{ is_nullable: "YES", column_default: null }]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);

test(
  "the server reads an unset workspace time zone as UTC",
  async () => {
    const ctx = await createTestDb("tenant_timezone_server_fallback");
    try {
      const [tenant] = await ctx.db
        .insert(tenants)
        .values({ slug: "tenant-timezone-server", display_name: "Server" })
        .returning({ id: tenants.id });
      if (!tenant) throw new Error("test tenant was not created");

      expect((await spendWorkspace(ctx.db, tenant.id)).timezone).toBe("UTC");
      expect(
        (await readPushPreference(ctx.db, { tenant_id: tenant.id, user_id: UNKNOWN_USER }))
          .timezone,
      ).toBe("UTC");
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
