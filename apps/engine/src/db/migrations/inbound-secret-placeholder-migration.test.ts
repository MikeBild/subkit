import { expect, test } from "bun:test";
import { runMigrations } from "../migrate.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const TAG = "0070_inbound_secret_placeholder";

const BOUND = { kind: "create", placeholder_secret: true };

test(
  "an existing hook counts as missing its secret only when the engine can tell",
  async () => {
    const migration = EMBEDDED_MIGRATIONS.find((entry) => entry.tag === TAG);
    if (!migration) throw new Error("placeholder migration is missing");
    const earlier = EMBEDDED_MIGRATIONS.filter((entry) => entry.idx < migration.idx);
    const ctx = await createTestDb("inbound_secret_placeholder", earlier);
    try {
      const one = async (text: string, values: unknown[]): Promise<string> => {
        const { rows } = await ctx.pool.query<{ id: string }>(text, values);
        if (!rows[0]) throw new Error("fixture row missing");
        return rows[0].id;
      };
      const tenant = await one(
        "INSERT INTO tenants (slug, display_name) VALUES ('hooks', 'hooks') RETURNING id",
        [],
      );
      const workflow = await one(
        "INSERT INTO workflows (tenant_id, slug, name, lifecycle) VALUES ($1, 'hooks', 'hooks', 'active') RETURNING id",
        [tenant],
      );
      const hook = (slug: string, origin: "trigger" | "crud") =>
        one(
          `INSERT INTO webhooks_inbound
             (tenant_id, slug, workflow_id, verifier, origin, secret_ciphertext, secret_iv, secret_auth_tag)
           VALUES ($1, $2, $3, 'github', $4, '\\x00', '\\x00', '\\x00') RETURNING id`,
          [tenant, slug, workflow, origin],
        );
      const audit = (hookId: string, action: string, metadata: object) =>
        ctx.pool.query(
          `INSERT INTO audit_log (id, tenant_id, actor_type, action, resource_type, resource_id, result, metadata)
           VALUES (gen_random_uuid(), $1, 'system', $2, 'webhook_inbound', $3, 'success', $4)`,
          [tenant, action, hookId, JSON.stringify(metadata)],
        );

      const untouched = await hook("a-placeholder", "trigger");
      await audit(untouched, "webhook.trigger.bound", BOUND);
      await audit(untouched, "webhook.trigger.bound", { kind: "update" });

      await hook("b-no-creation-entry", "trigger");

      const fired = await hook("c-accepted-a-delivery", "trigger");
      await audit(fired, "webhook.trigger.bound", BOUND);
      await audit(fired, "webhook.trigger.fired", {});

      const deduped = await hook("d-saw-an-event", "trigger");
      await audit(deduped, "webhook.trigger.bound", BOUND);
      await ctx.pool.query(
        "INSERT INTO webhook_replay_seen (tenant_id, webhook_id, standard_webhook_id) VALUES ($1, $2, 'evt')",
        [tenant, deduped],
      );

      const held = await hook("e-held-a-delivery", "trigger");
      await audit(held, "webhook.trigger.bound", BOUND);
      await ctx.pool.query(
        `INSERT INTO webhook_held_deliveries
           (tenant_id, inbound_id, workflow_id, delivery_id, event_type, payload, body_bytes, reason_code, expires_at)
         VALUES ($1, $2, $3, 'evt', 'push', '{}', 2, 'execution_authority_required', now())`,
        [tenant, held, workflow],
      );

      await hook("f-created-by-a-person", "crud");

      await runMigrations(ctx.db);

      const { rows } = await ctx.pool.query<{ slug: string; secret_placeholder: boolean }>(
        "SELECT slug, secret_placeholder FROM webhooks_inbound ORDER BY slug",
      );
      expect(rows.map((row) => [row.slug, row.secret_placeholder])).toEqual([
        ["a-placeholder", true],
        ["b-no-creation-entry", false],
        ["c-accepted-a-delivery", false],
        ["d-saw-an-event", false],
        ["e-held-a-delivery", false],
        ["f-created-by-a-person", false],
      ]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
