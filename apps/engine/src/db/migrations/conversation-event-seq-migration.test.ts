import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runMigrations } from "../migrate.ts";
import { createRowSecurityDb } from "../tests/row-security-setup.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT } from "../tests/setup.ts";
import { EMBEDDED_MIGRATIONS } from "./embedded.ts";

const TAG = "0060_conversation_event_seq";

test("the event order is added without rewriting the conversation tables", () => {
  const sql = readFileSync(`${import.meta.dir}/${TAG}.sql`, "utf8");
  expect(sql).toContain('CREATE SEQUENCE IF NOT EXISTS "conversation_event_seq"');
  for (const table of ["conversation_messages", "conversation_tool_calls"]) {
    expect(sql).toContain(`ALTER TABLE "${table}" ADD COLUMN "seq" bigint;`);
    expect(sql).toContain(
      `ALTER TABLE "${table}" ALTER COLUMN "seq" SET DEFAULT nextval('conversation_event_seq');`,
    );
  }
  expect(sql).not.toMatch(/ADD COLUMN "seq" bigint DEFAULT/);
  expect(sql).toContain(
    'ALTER SEQUENCE "conversation_event_seq" OWNED BY "conversation_messages"."seq";',
  );
  const journal = JSON.parse(readFileSync(`${import.meta.dir}/meta/_journal.json`, "utf8"));
  const index = journal.entries.findIndex((entry: { tag: string }) => entry.tag === TAG);
  expect(index).toBeGreaterThan(0);
  expect(journal.entries[index - 1].tag).toBe("0059_conversation_subjects");
});

test(
  "existing rows keep no order number and new messages and tool calls share one rising order",
  async () => {
    const target = EMBEDDED_MIGRATIONS.find((migration) => migration.tag === TAG);
    if (!target) throw new Error(`${TAG} is not embedded`);
    const baseline = EMBEDDED_MIGRATIONS.filter((migration) => migration.idx < target.idx);
    const ctx = await createTestDb("conversation_event_seq", baseline);
    try {
      const { rows: tenants } = await ctx.pool.query<{ id: string }>(
        "INSERT INTO tenants (slug, display_name) VALUES ('event-seq', 'Event seq') RETURNING id",
      );
      const tenant = tenants[0]?.id;
      if (!tenant) throw new Error("test tenant was not created");
      const { rows: convs } = await ctx.pool.query<{ id: string }>(
        "INSERT INTO conversations (tenant_id, status) VALUES ($1, 'active') RETURNING id",
        [tenant],
      );
      const conversation = convs[0]?.id;
      if (!conversation) throw new Error("conversation was not created");
      const { rows: before } = await ctx.pool.query<{ id: string }>(
        `INSERT INTO conversation_messages (tenant_id, conversation_id, role, content)
         VALUES ($1, $2, 'user', '{"text":"before"}') RETURNING id`,
        [tenant, conversation],
      );

      expect(await runMigrations(ctx.db)).toMatchObject({
        applied: EMBEDDED_MIGRATIONS.length - baseline.length,
      });

      const { rows: old } = await ctx.pool.query<{ seq: string | null }>(
        "SELECT seq FROM conversation_messages WHERE id = $1",
        [before[0]?.id],
      );
      expect(old[0]?.seq).toBeNull();

      const message = async (text: string) => {
        const { rows } = await ctx.pool.query<{ id: string; seq: string }>(
          `INSERT INTO conversation_messages (tenant_id, conversation_id, role, content)
           VALUES ($1, $2, 'assistant', jsonb_build_object('text', $3::text)) RETURNING id, seq`,
          [tenant, conversation, text],
        );
        return rows[0];
      };
      const first = await message("first");
      const { rows: calls } = await ctx.pool.query<{ seq: string }>(
        `INSERT INTO conversation_tool_calls (tenant_id, conversation_id, parent_message_id, tool, input)
         VALUES ($1, $2, $3, 'search', '{}') RETURNING seq`,
        [tenant, conversation, first?.id],
      );
      const second = await message("second");
      const order = [first?.seq, calls[0]?.seq, second?.seq].map(Number);
      expect(order.every((value) => Number.isSafeInteger(value) && value > 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(new Set(order).size).toBe(3);
    } finally {
      await ctx.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);

test(
  "the event order sequence moves with its table, so a new owner can dump it",
  async () => {
    const rls = await createRowSecurityDb("conversation_event_seq_owner");
    try {
      const { rows: owners } = await rls.ctx.pool.query<{ owner: string }>(
        `SELECT pg_get_userbyid(c.relowner) AS owner
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'subkit' AND c.relname = 'conversation_event_seq'`,
      );
      expect(owners[0]?.owner).toBe(rls.owner.role);
      const { rows } = await rls.owner.pool.query<{ is_called: boolean }>(
        "SELECT is_called FROM subkit.conversation_event_seq",
      );
      expect(rows).toHaveLength(1);
    } finally {
      await rls.cleanup();
    }
  },
  TEST_DB_HOOK_TIMEOUT,
);
