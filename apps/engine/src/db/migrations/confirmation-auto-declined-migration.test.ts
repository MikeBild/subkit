import { expect, test } from "bun:test";
import { runMigrations } from "../migrate.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const TAG = "0055_confirmation_auto_declined";

test(
  "the migration turns stored auto_declined confirmations into declined and keeps the rest",
  async () => {
    const migration = EMBEDDED_MIGRATIONS.find((entry) => entry.tag === TAG);
    if (!migration) throw new Error("auto_declined migration is missing");
    const baseline = EMBEDDED_MIGRATIONS.filter((entry) => entry.idx < migration.idx);
    const ctx = await createTestDb("confirmation_auto_declined", baseline);
    try {
      const tenant = await ctx.pool.query<{ id: string }>(
        `INSERT INTO tenants (slug, display_name) VALUES ('auto-declined', 'Auto declined') RETURNING id`,
      );
      const tenantId = tenant.rows[0]?.id;
      const conversation = await ctx.pool.query<{ id: string }>(
        `INSERT INTO conversations (tenant_id, status) VALUES ($1, 'active') RETURNING id`,
        [tenantId],
      );
      const conversationId = conversation.rows[0]?.id;
      for (const [tool, state] of [
        ["old_call", "auto_declined"],
        ["kept_call", "confirmed"],
      ] as const) {
        await ctx.pool.query(
          `INSERT INTO conversation_tool_calls (tenant_id, conversation_id, tool, input, confirmation_state, interaction_log)
           VALUES ($1, $2, $3, '{}'::jsonb, $4, $5::jsonb)`,
          [
            tenantId,
            conversationId,
            tool,
            state,
            JSON.stringify([{ type: `user_${state}`, ts: "2026-01-01T00:00:00.000Z" }]),
          ],
        );
        await ctx.pool.query(
          `INSERT INTO conversation_messages (tenant_id, conversation_id, role, content)
           VALUES ($1, $2, 'user', $3::jsonb)`,
          [
            tenantId,
            conversationId,
            JSON.stringify({ kind: "confirmation_decision", text: tool, tool, to_state: state }),
          ],
        );
      }

      expect(await runMigrations(ctx.db)).toMatchObject({
        applied: EMBEDDED_MIGRATIONS.length - baseline.length,
      });

      const calls = await ctx.pool.query(
        "SELECT tool, confirmation_state, interaction_log->0->>'type' AS logged FROM conversation_tool_calls ORDER BY tool",
      );
      expect(calls.rows).toEqual([
        { tool: "kept_call", confirmation_state: "confirmed", logged: "user_confirmed" },
        { tool: "old_call", confirmation_state: "declined", logged: "user_auto_declined" },
      ]);
      const messages = await ctx.pool.query(
        "SELECT content->>'tool' AS tool, content->>'to_state' AS state, content->>'text' AS text FROM conversation_messages ORDER BY 1",
      );
      expect(messages.rows).toEqual([
        { tool: "kept_call", state: "confirmed", text: "kept_call" },
        { tool: "old_call", state: "declined", text: "old_call" },
      ]);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
