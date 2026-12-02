import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { seedPilotRoute } from "../../test-helpers/pilot-route.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { readAiRoleRoutes } from "../persistence/role-routes.ts";
import {
  loadPilotLanguageModel,
  PILOT_LIMITS,
  PILOT_MAX_COST_EUR,
  pilotRoute,
  pilotRouteForTenant,
} from "./pilot-route.ts";

const nextId = createDeterministicUuidFactory(48);
let testDb: TestDb;
let operator = "";
let workspace = "";

beforeEach(async () => {
  await ensureTestConfig();
  testDb = await createTestDb("pilot-route");
  await testDb.db.update(tenants).set({ is_operator: false });
  const [owner] = await testDb.db
    .insert(tenants)
    .values({ slug: nextId(), display_name: "Operator" })
    .returning();
  const [member] = await testDb.db
    .insert(tenants)
    .values({ slug: nextId(), display_name: "Workspace" })
    .returning();
  if (!owner || !member) throw new Error("tenant fixture failed");
  operator = owner.id;
  workspace = member.id;
});

afterEach(async () => {
  if (testDb) await testDb.cleanup();
});

describe("hosted trial pilot route", () => {
  test("stays off without an operator workspace or a pilot assignment", async () => {
    expect(await pilotRoute(testDb.db)).toBeNull();
    await testDb.db.update(tenants).set({ is_operator: true }).where(eq(tenants.id, operator));
    expect(await pilotRoute(testDb.db)).toBeNull();
    expect((await pilotRouteForTenant(testDb.db, operator)).status).toBe("not_assigned");
  });

  test("uses the operator's pilot connection with the fixed ceilings", async () => {
    const connection = await seedPilotRoute(testDb.db, operator, {
      kind: "anthropic",
      model: "claude-haiku-4-5",
      api_key: "operator-only-fixture",
    });
    const route = await pilotRoute(testDb.db);
    expect(route).toEqual({
      operator_tenant_id: operator,
      connection_id: connection.id,
      provider: "anthropic",
      model: "claude-haiku-4-5",
      max_input_tokens: PILOT_LIMITS.max_input_tokens,
      max_output_tokens: PILOT_LIMITS.max_output_tokens,
      max_cost_eur: PILOT_MAX_COST_EUR,
    });
    expect(JSON.stringify(route)).not.toContain("operator-only-fixture");
    expect(PILOT_MAX_COST_EUR).toBe(0.38048);
    expect(await readAiRoleRoutes(testDb.db, workspace, "pilot")).toEqual([]);
  });

  test("refuses a model whose catalog price exceeds the fixed ceilings", async () => {
    await seedPilotRoute(testDb.db, operator, {
      kind: "openai",
      model: "gpt-4-turbo",
      api_key: "operator-only-fixture",
    });
    expect(await pilotRoute(testDb.db)).toBeNull();
    expect((await pilotRouteForTenant(testDb.db, operator)).status).toBe("price_above_limit");
  });

  test("refuses a model without a known price", async () => {
    await seedPilotRoute(testDb.db, operator, {
      kind: "openai",
      model: "unpriced-fixture-model",
      api_key: "operator-only-fixture",
    });
    expect((await pilotRouteForTenant(testDb.db, operator)).status).toBe("missing_price");
  });

  test("refuses a connection without a key", async () => {
    await seedPilotRoute(testDb.db, operator, { kind: "anthropic", model: "claude-haiku-4-5" });
    expect((await pilotRouteForTenant(testDb.db, operator)).status).toBe("missing_key");
  });

  test("loads the model only while the route still belongs to the operator", async () => {
    await seedPilotRoute(testDb.db, operator, {
      kind: "anthropic",
      model: "claude-haiku-4-5",
      api_key: "operator-only-fixture",
    });
    const route = await pilotRoute(testDb.db);
    if (!route) throw new Error("pilot route fixture failed");
    expect(await loadPilotLanguageModel(testDb.db, route)).toBeDefined();
    await testDb.db.update(tenants).set({ is_operator: false }).where(eq(tenants.id, operator));
    await testDb.db.update(tenants).set({ is_operator: true }).where(eq(tenants.id, workspace));
    await expect(loadPilotLanguageModel(testDb.db, route)).rejects.toThrow();
    expect(await pilotRoute(testDb.db)).toBeNull();
  });
});
