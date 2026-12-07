import { expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { tenants } from "../schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";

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
