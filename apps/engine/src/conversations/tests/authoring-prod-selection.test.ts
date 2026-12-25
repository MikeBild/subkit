import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectors, tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { resolveConnectors } from "../authoring-grounding.ts";

let db: TestDb;
let tenant_id: string;
let dev: string;
let prod: string;
beforeAll(async () => {
  db = await createTestDb("authoring_prod_selection");
  const rows = await db.db
    .insert(tenants)
    .values([
      { slug: "selection", display_name: "Selection" },
      { slug: "foreign", display_name: "Foreign" },
    ])
    .returning();
  tenant_id = rows[0]!.id;
  const base = {
    tenant_id,
    slug: "google-gmail",
    display_name: "Gmail",
    driver: "http" as const,
    auth_type: "none" as const,
    config: {},
  };
  const inserted = await db.db
    .insert(connectors)
    .values([
      { ...base, environment: "dev" },
      { ...base, environment: "prod" },
      { ...base, environment: "prod", deleted_at: new Date(FROZEN_NOW) },
      { ...base, environment: "prod", tenant_id: rows[1]!.id },
    ])
    .returning();
  dev = inserted[0]!.id;
  prod = inserted[1]!.id;
});
afterAll(async () => {
  await db?.cleanup();
});

test("AC-8: prod authoring selects only the unique live same-tenant prod slug and discloses it", async () => {
  const result = await resolveConnectors({ db: db.db, tenant_id }, ["google-gmail"], "prod");
  expect(result.resolved.map((c) => c.id)).toEqual([prod]);
  expect(result.unresolved).toEqual([]);
  expect(result.selection_notes.join(" ")).toContain(prod);
  expect(result.selection_notes.join(" ")).toContain("google-gmail");
});

test("AC-8: explicit dev ID and dev authoring are never silently replaced", async () => {
  const explicit = await resolveConnectors({ db: db.db, tenant_id }, [dev], "prod");
  expect(explicit.resolved.map((c) => c.id)).toEqual([dev]);
  const development = await resolveConnectors({ db: db.db, tenant_id }, ["google-gmail"], "dev");
  expect(development.resolved.map((c) => c.id).sort()).toEqual([dev, prod].sort());
});

test("AC-8: a lone dev candidate retains existing behavior", async () => {
  await db.db.insert(connectors).values(
    ["dev"].map((environment) => ({
      tenant_id,
      slug: "ambiguous",
      display_name: "Ambiguous",
      driver: "http" as const,
      auth_type: "none" as const,
      environment: environment as "dev" | "prod",
      config: {},
    })),
  );
  const result = await resolveConnectors({ db: db.db, tenant_id }, ["ambiguous"], "prod");
  expect(result.resolved).toHaveLength(1);
  expect(result.selection_notes).toEqual([]);
});

test("AC-8: documentation resolution and mixed explicit references retain their scope", async () => {
  const docs = await resolveConnectors({ db: db.db, tenant_id }, ["google-gmail"]);
  expect(docs.resolved.map((c) => c.id).sort()).toEqual([dev, prod].sort());
  expect(docs.selection_notes).toEqual([]);
  const mixed = await resolveConnectors(
    { db: db.db, tenant_id },
    [dev, "google-gmail", "missing"],
    "prod",
  );
  expect(mixed.resolved.map((c) => c.id).sort()).toEqual([dev, prod].sort());
  expect(mixed.unresolved).toEqual(["missing"]);
});
