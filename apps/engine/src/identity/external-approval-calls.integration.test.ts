import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ResolvedPrincipal } from "../auth/types.ts";
import { connectors, externalApprovalPolicies, users } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { builtinRoleId } from "../rbac/roles.ts";
import { seedTenant } from "../test-helpers/seed.ts";
import {
  connectorToolCall,
  resolveExternalPolicy,
  verifyExternalReceipt,
  workflowRequestNeedsApproval,
} from "./persistence/external-approval-policy.ts";
import { readSetupPreferences, writeSetupPreferences } from "./setup-preferences.ts";

let fixture: TestDb;
beforeAll(async () => {
  fixture = await createTestDb("external_approval_calls");
});
afterAll(async () => {
  await fixture?.cleanup();
});

test("HTTP probes select the requested tenant and environment before creating a receipt", async () => {
  const { db } = fixture;
  const tenant = await seedTenant(db, { slug: "approval-probe" });
  const other = await seedTenant(db, { slug: "other-probe" });
  const base = "https://api.example.test";
  const [prod] = await db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      slug: "responses",
      driver: "http",
      display_name: "Responses",
      environment: "prod",
      base_url: base,
    })
    .returning();
  if (!prod) throw new Error("missing connector");
  const args = {
    connector_slug: prod.slug,
    environment: "prod",
    method: "POST",
    path: "/v1/responses",
  };
  expect(
    await connectorToolCall(db, tenant.id, "probe_connector", { ...args, environment: "dev" }),
  ).toBeNull();
  expect(await connectorToolCall(db, other.id, "probe_connector", args)).toBeNull();
  const call = await connectorToolCall(db, tenant.id, "probe_connector", args);
  expect(call).toMatchObject({ connector_id: prod.id, method: args.method, path: args.path });
  if (!call) throw new Error("missing probe call");
  expect(await resolveExternalPolicy(db, tenant.id, call)).toMatchObject({ mode: "ask" });
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [
      {
        area: "http",
        connector_id: prod.id,
        operation: "POST https://api.example.test/v1/responses",
        mode: "allow",
      },
    ],
  });
  const receipt = await resolveExternalPolicy(db, tenant.id, call);
  if (!receipt) throw new Error("missing receipt");
  expect(receipt).toMatchObject({
    mode: "allow",
    operation: "POST https://api.example.test/v1/responses",
    rule_id: `http|${prod.id}|POST https://api.example.test/v1/responses`,
  });
  expect(await verifyExternalReceipt(db, tenant.id, call, receipt)).toEqual({ redirect: "manual" });
  await expect(verifyExternalReceipt(db, other.id, call, receipt)).rejects.toThrow();
});

test("GraphQL and SQL tool calls match read and write rules for their own connector", async () => {
  const { db } = fixture;
  const tenant = await seedTenant(db, { slug: "approval-drivers" });
  const [graphql, postgres] = await db
    .insert(connectors)
    .values([
      { tenant_id: tenant.id, slug: "graphql", driver: "graphql", display_name: "GraphQL" },
      { tenant_id: tenant.id, slug: "postgres", driver: "postgres", display_name: "Postgres" },
    ])
    .returning();
  if (!graphql || !postgres) throw new Error("missing connectors");
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [
      { area: "workspace", connector_id: null, operation: null, mode: "ask" },
      { area: "graphql", connector_id: graphql.id, operation: "query", mode: "allow" },
      { area: "postgres", connector_id: postgres.id, operation: "read", mode: "allow" },
    ],
  });
  for (const [connector, args, operation, mode] of [
    [graphql, { body: JSON.stringify({ query: "query { viewer { id } }" }) }, "query", "allow"],
    [graphql, { body: { query: "mutation { publish }" } }, "mutation", "ask"],
    [graphql, { body: "invalid JSON" }, "mutation", "ask"],
    [postgres, { sql: "SELECT 1" }, "read", "allow"],
    [postgres, { sql: "UPDATE notes SET archived = true", allow_writes: true }, "write", "ask"],
  ] as const) {
    const call = await connectorToolCall(db, tenant.id, "call_connector", {
      ...args,
      connector_id: connector.id,
    });
    if (!call) throw new Error("missing tool call");
    expect(await resolveExternalPolicy(db, tenant.id, call)).toMatchObject({
      area: connector.driver,
      operation,
      mode,
    });
  }
});

test("a tenant's device write default applies until the person explicitly asks before writing", async () => {
  const { db } = fixture;
  const tenant = await seedTenant(db, { slug: "device-approval" });
  const [person] = await db
    .insert(users)
    .values({
      tenant_id: tenant.id,
      role_id: await builtinRoleId(db, "admin"),
      email: "writer@example.test",
    })
    .returning();
  if (!person) throw new Error("missing user");
  const owner = { tenant_id: tenant.id, user_id: person.id };
  const principal: ResolvedPrincipal = {
    provider: "test",
    kind: "user",
    id: person.id,
    tenant_id: tenant.id,
    roles: ["admin"],
  };
  expect((await readSetupPreferences(db, owner)).ask_before_writing).toBe(true);
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [{ area: "workspace", connector_id: null, operation: null, mode: "allow" }],
  });
  expect((await readSetupPreferences(db, owner)).ask_before_writing).toBe(false);
  const call = {
    connector_id: null,
    device_area: "local_files" as const,
    driver_operation: "files.write",
    write: true,
  };
  expect(await workflowRequestNeedsApproval(db, tenant.id, call, principal)).toBe(false);
  expect(
    (await writeSetupPreferences(db, owner, { ask_before_writing: true }))?.ask_before_writing,
  ).toBe(true);
  expect(await workflowRequestNeedsApproval(db, tenant.id, call, principal)).toBe(true);
  expect(
    await workflowRequestNeedsApproval(
      db,
      tenant.id,
      { ...call, driver_operation: "files.read_text", write: false },
      principal,
    ),
  ).toBe(false);
});
