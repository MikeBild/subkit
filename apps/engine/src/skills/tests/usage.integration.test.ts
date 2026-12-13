import { afterAll, beforeAll, expect, test } from "bun:test";
import { AuditAction } from "../../audit/types.ts";
import { auditLog } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { getNowProvider, setTestNow } from "../../utils/clock.ts";
import { createSkill, listSkillSummaries } from "../service.ts";

let ctx: TestDb;
const previousClock = getNowProvider();
beforeAll(async () => {
  ctx = await createTestDb("skill_usage");
});
afterAll(async () => {
  setTestNow(previousClock);
  await ctx?.cleanup();
});

test("bug #1356: inventory counts only explicit successful loads by UTC day, Skill and workspace", async () => {
  setTestNow(() => Date.parse("2026-12-11T12:00:00Z"));
  const tenant = await seedTenant(ctx.db);
  const foreign = await seedTenant(ctx.db);
  const makeSkill = (title: string) =>
    createSkill(
      { tenant_id: tenant.id, input: { scope: "global", title, body: "Unicode 中文" } },
      ctx.db,
    );
  const alpha = await makeSkill("Alpha");
  const beta = await makeSkill("Beta");
  const empty = await makeSkill("Empty");
  const nextId = createDeterministicUuidFactory(1356);
  const event = (ts: string, overrides: Partial<typeof auditLog.$inferInsert> = {}) => ({
    id: nextId(),
    tenant_id: tenant.id,
    actor_type: "system",
    action: AuditAction.CONVERSATION_SKILL_LOADED,
    resource_type: "conversation",
    resource_id: nextId(),
    result: "success",
    reason: "skill_loaded",
    metadata: { skill_id: alpha.id },
    ts: new Date(ts),
    ...overrides,
  });
  await ctx.db
    .insert(auditLog)
    .values([
      event("2026-11-27T23:59:59.999Z"),
      event("2026-11-28T00:00:00Z"),
      event("2026-12-10T23:59:59.999Z"),
      event("2026-12-11T00:00:00Z"),
      event("2026-12-11T01:00:00Z", { reason: "skill_re_promoted" }),
      event("2026-12-11T02:00:00Z", { metadata: { skill_id: beta.id } }),
      event("2026-12-11T03:00:00Z", { tenant_id: foreign.id }),
      event("2026-12-12T00:00:00Z"),
      ...["denied", "error"].map((result) => event("2026-12-11T04:00:00Z", { result })),
      ...["automatic_selection", "task_attachment", null].map((reason) =>
        event("2026-12-11T04:00:00Z", { reason }),
      ),
      ...[AuditAction.SKILL_CREATED, AuditAction.SKILL_UPDATED, AuditAction.SKILL_ACTIVATED].map(
        (action) => event("2026-12-11T04:00:00Z", { action }),
      ),
      event("2026-12-11T04:00:00Z", { resource_type: "skill" }),
    ]);
  const rows = await listSkillSummaries(
    { tenant_id: tenant.id, q: "中文", sort: "title", order: "asc" },
    ctx.db,
  );
  expect(rows.map((row) => row.id)).toEqual([alpha.id, beta.id, empty.id]);
  expect(rows[0]).toMatchObject({
    usage_daily: [
      { date: "2026-11-28", count: 1 },
      { date: "2026-12-10", count: 1 },
      { date: "2026-12-11", count: 2 },
    ],
  });
  expect(rows[1]).toMatchObject({ usage_daily: [{ date: "2026-12-11", count: 1 }] });
  expect(rows[2]).toMatchObject({ usage_daily: [] });
  expect(await listSkillSummaries({ tenant_id: foreign.id }, ctx.db)).toEqual([]);
  const page = await listSkillSummaries(
    { tenant_id: tenant.id, sort: "title", order: "asc", limit: 1, offset: 1 },
    ctx.db,
  );
  expect(page).toEqual(rows.slice(1, 2));
});
