import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { externalMcpEventBindings } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { seedTenant, seedWorkflow } from "../../test-helpers/seed.ts";
import { dueEventBindingsForSystemSweep } from "../persistence/events.ts";
import { pollExternalMcpEventBinding } from "./events-runner.ts";
import { seedMcpConnector } from "./test-fixtures.ts";

let ctx: TestDb;
let tenant_id: string;
let connector_id: string;
let workflow_id: string;
let seq = 0;

beforeAll(async () => {
  ctx = await createTestDb("external-mcp-events");
  tenant_id = (
    await seedTenant(ctx.db, { slug: "external-events", display_name: "External events" })
  ).id;
  connector_id = (
    await seedMcpConnector(ctx.db, {
      tenant_id,
      slug: "events",
      url: "https://events.example.test/mcp",
    })
  ).id;
  workflow_id = (await seedWorkflow(ctx.db, { tenant_id, name: "event target" })).workflow.id;
});
afterAll(async () => ctx.cleanup());

async function binding() {
  const [row] = await ctx.db
    .insert(externalMcpEventBindings)
    .values({
      tenant_id,
      connector_id,
      workflow_id,
      event_name: "issue.created",
      arguments: { project: "one" },
      actor_id: "00000000-0000-4000-8000-000000000001",
      actor_type: "user",
      next_poll_at: new Date(getTestNow()),
    })
    .returning();
  return row!;
}
function client(events: unknown[]) {
  return {
    request: async () => ({
      resultType: "complete",
      events,
      cursor: `c-${++seq}`,
      truncated: false,
      hasMore: false,
      nextPollMs: 1000,
    }),
  };
}
const event = {
  eventId: "evt-1",
  name: "issue.created",
  timestamp: "2026-01-01T00:00:00.000Z",
  data: { id: "1" },
};

describe("external MCP event bindings", () => {
  test("persists a tenant-owned setup binding", async () => {
    const row = await binding();
    expect(row.tenant_id).toBe(tenant_id);
    expect(row.connector_id).toBe(connector_id);
    expect(row.workflow_id).toBe(workflow_id);
  });

  test("delivers once and suppresses a replay", async () => {
    const row = await binding();
    let delivered = 0;
    await pollExternalMcpEventBinding({
      db: ctx.db,
      binding_id: row.id,
      client: client([event]),
      trigger: async () => {
        delivered++;
      },
    });
    await pollExternalMcpEventBinding({
      db: ctx.db,
      binding_id: row.id,
      client: client([event]),
      trigger: async () => {
        delivered++;
      },
    });
    expect(delivered).toBe(1);
  });

  test("fresh authorization denial prevents remote poll and delivery", async () => {
    const row = await binding();
    let polled = false;
    await expect(
      pollExternalMcpEventBinding({
        db: ctx.db,
        binding_id: row.id,
        client: {
          request: async () => {
            polled = true;
            return {};
          },
        },
        authorize: async () => {
          throw new Error("permission_revoked");
        },
        trigger: async () => {},
      }),
    ).rejects.toThrow("permission_revoked");
    expect(polled).toBe(false);
  });

  test("reclaims an expired lease but not a live lease", async () => {
    const row = await binding();
    let delivered = 0;
    await ctx.db
      .update(externalMcpEventBindings)
      .set({
        lease_token: "00000000-0000-4000-8000-000000000099",
        lease_until: new Date(getTestNow() + 60_000),
      })
      .where(
        and(
          eq(externalMcpEventBindings.id, row.id),
          eq(externalMcpEventBindings.tenant_id, tenant_id),
        ),
      );
    expect(
      (
        await pollExternalMcpEventBinding({
          db: ctx.db,
          binding_id: row.id,
          client: client([event]),
          trigger: async () => {
            delivered++;
          },
        })
      ).claimed,
    ).toBe(false);
    await ctx.db
      .update(externalMcpEventBindings)
      .set({ lease_until: new Date(getTestNow() - 1) })
      .where(eq(externalMcpEventBindings.id, row.id));
    expect(
      (
        await pollExternalMcpEventBinding({
          db: ctx.db,
          binding_id: row.id,
          client: client([event]),
          trigger: async () => {
            delivered++;
          },
        })
      ).claimed,
    ).toBe(true);
    expect(delivered).toBe(1);
  });

  test("sweeps the oldest due binding across tenants instead of the first tenant", async () => {
    const otherTenant = await seedTenant(ctx.db, {
      slug: "external-events-other",
      display_name: "External events other",
    });
    const otherConnector = await seedMcpConnector(ctx.db, {
      tenant_id: otherTenant.id,
      slug: "events-other",
      url: "https://events-other.example.test/mcp",
    });
    const otherWorkflow = await seedWorkflow(ctx.db, {
      tenant_id: otherTenant.id,
      name: "other event target",
    });
    await ctx.db.insert(externalMcpEventBindings).values({
      tenant_id,
      connector_id,
      workflow_id,
      event_name: "late",
      arguments: {},
      actor_id: "00000000-0000-4000-8000-000000000001",
      actor_type: "user",
      next_poll_at: new Date(getTestNow() + 60_000),
    });
    const [oldest] = await ctx.db
      .insert(externalMcpEventBindings)
      .values({
        tenant_id: otherTenant.id,
        connector_id: otherConnector.id,
        workflow_id: otherWorkflow.workflow.id,
        event_name: "oldest",
        arguments: {},
        actor_id: "00000000-0000-4000-8000-000000000001",
        actor_type: "user",
        next_poll_at: new Date("2000-01-01T00:00:00.000Z"),
      })
      .returning();
    const due = await dueEventBindingsForSystemSweep(ctx.db, 1);
    expect(due).toEqual([{ id: oldest!.id, tenant_id: otherTenant.id }]);
  });
});
