import { expect, test } from "bun:test";
import { approvalModes, PROFILE_MODES } from "../../identity/index.ts";
import { runMigrations } from "../migrate.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const TAG = "0061_approval_classes";

test(
  "a workspace that let AI clients change SubKit keeps that as “changes in SubKit: allow”",
  async () => {
    const migration = EMBEDDED_MIGRATIONS.find((entry) => entry.tag === TAG);
    if (!migration) throw new Error("approval classes migration is missing");
    const baseline = EMBEDDED_MIGRATIONS.filter((entry) => entry.idx < migration.idx);
    const ctx = await createTestDb("approval_classes", baseline);
    try {
      for (const [slug, on] of [
        ["opted-out", true],
        ["kept-default", false],
      ] as const)
        await ctx.pool.query(
          `INSERT INTO tenants (slug, display_name, mcp_changes_without_grant) VALUES ($1, $1, $2)`,
          [slug, on],
        );

      expect(await runMigrations(ctx.db)).toMatchObject({
        applied: EMBEDDED_MIGRATIONS.length - baseline.length,
      });

      const rows = await ctx.pool.query<{ slug: string; approval_classes: unknown }>(
        "SELECT slug, approval_classes FROM tenants WHERE slug IN ('opted-out', 'kept-default') ORDER BY slug",
      );
      expect(rows.rows.map((row) => [row.slug, approvalModes(row.approval_classes)])).toEqual([
        ["kept-default", PROFILE_MODES.standard],
        ["opted-out", { ...PROFILE_MODES.standard, subkit_changes: "allow" }],
      ]);
      const column = await ctx.pool.query(
        "SELECT 1 FROM information_schema.columns WHERE table_schema = 'subkit' AND table_name = 'tenants' AND column_name = 'mcp_changes_without_grant'",
      );
      expect(column.rows).toEqual([]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
