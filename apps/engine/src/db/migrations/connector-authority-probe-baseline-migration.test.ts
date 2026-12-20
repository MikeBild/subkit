import { expect, test } from "bun:test";
import { runMigrations } from "../migrate.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const TAG = "0065_connector_authority_probe_baseline";

test(
  "every connector that already stores a probe path records it as the approved baseline",
  async () => {
    const migration = EMBEDDED_MIGRATIONS.find((entry) => entry.tag === TAG);
    if (!migration) throw new Error("probe baseline migration is missing");
    const baseline = EMBEDDED_MIGRATIONS.filter((entry) => entry.idx < migration.idx);
    const ctx = await createTestDb("probe_baseline", baseline);
    try {
      const tenant = await ctx.pool.query<{ id: string }>(
        "INSERT INTO tenants (slug, display_name) VALUES ('probe', 'probe') RETURNING id",
      );
      const probe_endpoint = { path: "/me", method: "GET" };
      for (const [slug, config] of [
        ["absent", { timeout_ms: 5 }],
        ["explicit-null", { probe_endpoint: null }],
        ["stored", { timeout_ms: 5, probe_endpoint }],
      ] as const)
        await ctx.pool.query(
          "INSERT INTO connectors (tenant_id, slug, display_name, driver, config) VALUES ($1, $2, $2, 'http', $3)",
          [tenant.rows[0]?.id, slug, JSON.stringify(config)],
        );

      await runMigrations(ctx.db);

      const rows = await ctx.pool.query<{ slug: string; authority_probe_baseline: unknown }>(
        "SELECT slug, authority_probe_baseline FROM connectors ORDER BY slug",
      );
      expect(rows.rows).toEqual([
        { slug: "absent", authority_probe_baseline: null },
        { slug: "explicit-null", authority_probe_baseline: { probe_endpoint: null } },
        { slug: "stored", authority_probe_baseline: { probe_endpoint } },
      ]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
