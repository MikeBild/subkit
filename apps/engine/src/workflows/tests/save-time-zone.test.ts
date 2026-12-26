import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createWorkflow } from "../service.ts";
import {
  scheduleTimeZoneIssues,
  validateTenantWorkflowDef,
  validateTenantWorkflowDefForInput,
} from "../tenant-validator.ts";

let ctx: TestDb;
let tenant_id: string;

beforeAll(async () => {
  ctx = await createTestDb("save_time_zone");
  const [row] = await ctx.db
    .insert(tenants)
    .values({ slug: "t-save-time-zone", display_name: "Time zones" })
    .returning();
  if (!row) throw new Error("seed tenant failed");
  tenant_id = row.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

const scheduled = (tz: string) => ({
  name: `Daily digest ${tz}`,
  trigger: { kind: "schedule" as const, cron: "0 9 * * *", tz },
  steps: [
    {
      id: "fetch",
      kind: "request" as const,
      method: "GET" as const,
      url: "https://api.example.com/x",
    },
  ],
});

describe("a schedule trigger's time zone", () => {
  test("a save names the unknown zone and stores nothing", async () => {
    const result = await createWorkflow(
      { tenant_id, actor_id: null, def: scheduled("Europe/Berln") as never },
      ctx.db,
    );
    expect(result.workflow).toBeUndefined();
    expect(result.errors?.join("\n")).toContain('trigger.tz: "Europe/Berln" is not a known IANA');
  });

  test("a save with a known zone goes through", async () => {
    const result = await createWorkflow(
      { tenant_id, actor_id: null, def: scheduled("Europe/Berlin") as never },
      ctx.db,
    );
    expect(result.errors).toBeUndefined();
    expect(result.workflow).toBeDefined();
  });

  test("a stored definition with an unknown zone still loads and runs by hand", async () => {
    const def = scheduled("Europe/Berln");
    expect((await validateTenantWorkflowDef(def, tenant_id, ctx.db)).ok).toBe(true);
    expect((await validateTenantWorkflowDefForInput(def, tenant_id, ctx.db)).ok).toBe(true);
  });

  test("only schedule triggers are checked", () => {
    expect(scheduleTimeZoneIssues(undefined)).toEqual([]);
    expect(
      scheduleTimeZoneIssues({ name: "x", trigger: { kind: "request" }, steps: [] } as never),
    ).toEqual([]);
  });
});
