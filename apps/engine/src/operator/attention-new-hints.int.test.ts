import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { llmConnections, llmRoleRoutes, workflowsSchedules } from "../db/schema/index.ts";
import { seedPatchableWorkflow } from "../test-helpers/patch-candidates.ts";
import { adminPrincipal } from "../test-helpers/principals.ts";
import { buildAttention, invalidateAttention } from "./attention.ts";
import { tenant_id, testDb, useAttentionTenant } from "./attention-fixtures.ts";
import { readRetiringModels } from "./model-retirement-attention.ts";
import { withInvalidTimeZones } from "./schedule-timezone-attention.ts";

useAttentionTenant();

async function entries(reason: string) {
  invalidateAttention();
  const attention = await buildAttention(testDb.db, adminPrincipal(tenant_id));
  return attention.items.filter((entry) => entry.reason === reason);
}

describe("a stored schedule in an unknown time zone", () => {
  test("is reported until the zone is corrected", async () => {
    const { workflow_id } = await seedPatchableWorkflow(testDb.db, tenant_id, "timezone-hint");
    const [row] = await testDb.db
      .insert(workflowsSchedules)
      .values({ tenant_id, workflow_id, cron: "0 9 * * *", timezone: "Europe/Berln" })
      .returning();
    if (!row) throw new Error("seed schedule failed");

    const found = await entries("schedule_timezone_invalid");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      class: "stopped",
      subject: { kind: "workflow", id: workflow_id },
      detail: "Europe/Berln",
      since: row.created_at.toISOString(),
    });

    await testDb.db
      .update(workflowsSchedules)
      .set({ timezone: "Europe/Berlin" })
      .where(eq(workflowsSchedules.id, row.id));
    expect(await entries("schedule_timezone_invalid")).toEqual([]);
  });

  test("a failed read marks the source as failed instead of claiming all is well", async () => {
    const broken = {
      select: () => {
        throw new Error("schedules unreadable");
      },
    } as unknown as typeof testDb.db;
    const facts = await withInvalidTimeZones(broken, tenant_id, {
      sources: { schedules: "answered" },
      candidates: [],
      status: null,
    });
    expect(facts.sources.schedules).toBe("failed");
  });
});

describe("a stored model route onto a retiring model", () => {
  test("is reported with its shutdown date until the route moves on", async () => {
    const [connection] = await testDb.db
      .insert(llmConnections)
      .values({ tenant_id, name: "Retiring", kind: "openai" })
      .returning();
    if (!connection) throw new Error("seed connection failed");
    await testDb.db.insert(llmRoleRoutes).values({
      tenant_id,
      role: "chat",
      position: 0,
      connection_id: connection.id,
      model: "gpt-4.1-mini",
    });

    const read = () => readRetiringModels(testDb.db, tenant_id, null, new Date("2026-12-25"));
    expect((await read()).map(({ item }) => item)).toMatchObject([
      {
        id: "model-retiring:openai:gpt-4.1-mini",
        deadline: "2027-01-14T00:00:00.000Z",
        detail: "GPT-6 Luna",
      },
    ]);

    await testDb.db
      .update(llmRoleRoutes)
      .set({ model: "gpt-6-luna" })
      .where(eq(llmRoleRoutes.connection_id, connection.id));
    expect(await read()).toEqual([]);
  });
});
