import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { DriverEnum } from "../connectors/types.ts";
import {
  connectors,
  externalApprovalPolicies,
  fileLinks,
  files,
  tenants,
} from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import {
  driverOperations,
  effectiveRule,
  externalPolicyView,
  httpOperation,
  resolveExternalPolicy,
  resolveFileEgress,
  verifyExternalReceipt,
} from "./persistence/external-approval-policy.ts";
import { storedAskBeforeWriting } from "./setup-preferences.ts";

const base = "https://api.example.test/v1";
const operation = `POST ${base}/responses`;
test("a specific operation overrides its connector and its area", () => {
  const action = { area: "http" as const, connector_id: "A", operation };
  const rules = [
    { ...action, connector_id: null, operation: null, mode: "ask" as const },
    { ...action, operation: null, mode: "allow" as const },
    { ...action, mode: "ask" as const },
  ];
  expect(effectiveRule(rules, action)).toBe("ask");
  expect(effectiveRule(rules, { ...action, operation: `GET ${base}` })).toBe("allow");
  expect(effectiveRule(rules, { ...action, connector_id: "B" })).toBe("ask");
  expect(httpOperation(base, "post", "/v1/responses?secret=hidden")).toBe(operation);
  expect(httpOperation(base, "POST", "https://other.example.test/v1/responses")).toBeNull();
});
let fixture: TestDb;
beforeAll(async () => {
  fixture = await createTestDb("external_rules");
});
afterAll(async () => {
  await fixture?.cleanup();
});
test("rules require explicit adoption of old connectors, stay within their tenant and are rechecked before sending", async () => {
  const db = fixture.db;
  const [a, b] = await db
    .insert(tenants)
    .values(["rules-a", "rules-b"].map((slug) => ({ slug, display_name: slug })))
    .returning();
  if (!a || !b) throw new Error("missing tenants");
  const [connector] = await db
    .insert(connectors)
    .values({ tenant_id: a.id, driver: "http", slug: "api", display_name: "API", base_url: base })
    .returning();
  if (!connector) throw new Error("missing connector");
  const call = { connector_id: connector.id, method: "POST", path: "responses" };
  const draft = { ...call, source: "workflow" as const, workflow_id: null };
  expect((await resolveExternalPolicy(db, a.id, call))?.mode).toBe("ask");
  expect(await resolveExternalPolicy(db, a.id, draft)).toBeNull();
  expect((await externalPolicyView(db, a.id)).legacy.map((r) => r.id)).toContain(connector.id);
  await db.insert(externalApprovalPolicies).values({
    tenant_id: a.id,
    legacy_before: connector.created_at,
    rules: [{ area: "http", connector_id: connector.id, operation, mode: "allow" }],
    revision: 1,
  });
  expect(await resolveExternalPolicy(db, a.id, call)).toBeNull();
  await db
    .update(externalApprovalPolicies)
    .set({ adopted: [connector.id] })
    .where(eq(externalApprovalPolicies.tenant_id, a.id));
  const receipt = await resolveExternalPolicy(db, a.id, call);
  expect(receipt?.mode).toBe("allow");
  expect((await resolveExternalPolicy(db, a.id, draft))?.mode).toBe("allow");
  if (!receipt) throw new Error("missing receipt");
  expect(await resolveExternalPolicy(db, b.id, call)).toBeNull();
  await expect(
    verifyExternalReceipt(db, a.id, { ...call, path: "/files" }, receipt),
  ).rejects.toThrow();
  await db
    .update(externalApprovalPolicies)
    .set({ revision: 2 })
    .where(eq(externalApprovalPolicies.tenant_id, a.id));
  await expect(verifyExternalReceipt(db, a.id, call, receipt)).rejects.toThrow();
});

test("every driver inherits its own workspace default, supports an exception and preserves a personal choice", async () => {
  const { db } = fixture;
  const [tenant] = await db
    .insert(tenants)
    .values({ slug: "driver-matrix", display_name: "Matrix" })
    .returning();
  const [other] = await db
    .insert(tenants)
    .values({ slug: "driver-other", display_name: "Other" })
    .returning();
  if (!tenant || !other) throw new Error("missing tenant");
  const owner = { tenant_id: tenant.id, user_id: createDeterministicUuidFactory(4537)() };
  expect(await storedAskBeforeWriting(db, owner)).toBe(true);
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [{ area: "workspace", connector_id: null, operation: null, mode: "allow" }],
  });
  expect(await storedAskBeforeWriting(db, owner)).toBe(false);
  expect(await storedAskBeforeWriting(db, { ...owner, tenant_id: other.id })).toBe(true);
  for (const driver of DriverEnum.options) {
    const [c] = await db
      .insert(connectors)
      .values({ tenant_id: tenant.id, driver, slug: driver, display_name: driver, base_url: base })
      .returning();
    if (!c) throw new Error("missing connector");
    const operation = driverOperations(driver)[0] ?? "send";
    const call = {
      connector_id: c.id,
      mcp_tool: "send",
      method: "POST",
      path: "/v1/responses",
      driver_operation: operation,
    };
    const receipt = await resolveExternalPolicy(db, tenant.id, call);
    expect(receipt?.area).toBe(driver);
    expect(receipt?.mode).toBe("allow");
    expect(await resolveExternalPolicy(db, other.id, call)).toBeNull();
    if (!receipt) throw new Error("missing receipt");
    await db
      .update(externalApprovalPolicies)
      .set({
        revision: 2,
        rules: [
          { area: "workspace", connector_id: null, operation: null, mode: "allow" },
          { area: driver, connector_id: c.id, operation: receipt.operation, mode: "ask" },
        ],
      })
      .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
    expect((await resolveExternalPolicy(db, tenant.id, call))?.mode).toBe("ask");
    await expect(verifyExternalReceipt(db, tenant.id, call, receipt)).rejects.toThrow();
  }
});

test("bug #1366: Egress rules resolve independently for legacy connectors without changing Write defaults", async () => {
  const { db } = fixture;
  const [tenant] = await db
    .insert(tenants)
    .values({ slug: "egress-isolation", display_name: "Egress" })
    .returning();
  if (!tenant) throw new Error("missing tenant");
  const [connector] = await db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      driver: "http",
      slug: "mail",
      display_name: "Mail",
      base_url: base,
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  const call = {
    connector_id: connector.id,
    method: "GET",
    path: "responses",
    class: "egress" as const,
  };
  expect((await resolveExternalPolicy(db, tenant.id, call))?.mode).toBe("ask");
  const workspace = {
    area: "workspace" as const,
    connector_id: null,
    operation: null,
    mode: "allow" as const,
    class: "egress" as const,
  };
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    legacy_before: connector.created_at,
    rules: [workspace],
  });
  expect((await resolveExternalPolicy(db, tenant.id, call))?.mode).toBe("allow");
  expect(
    await storedAskBeforeWriting(db, {
      tenant_id: tenant.id,
      user_id: createDeterministicUuidFactory(4538)(),
    }),
  ).toBe(true);
  expect(await resolveExternalPolicy(db, tenant.id, { ...call, class: undefined })).toBeNull();
  const target = {
    area: "http" as const,
    connector_id: connector.id,
    operation: null,
    mode: "ask" as const,
    class: "egress" as const,
  };
  await db
    .update(externalApprovalPolicies)
    .set({ rules: [workspace, target] })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  expect((await resolveExternalPolicy(db, tenant.id, call))?.mode).toBe("ask");
  await db
    .update(externalApprovalPolicies)
    .set({
      rules: [workspace, target, { ...target, operation: `GET ${base}/responses`, mode: "allow" }],
    })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  const receipt = await resolveExternalPolicy(db, tenant.id, call);
  expect(receipt?.mode).toBe("allow");
  if (!receipt) throw new Error("missing receipt");
  expect(await verifyExternalReceipt(db, tenant.id, call, receipt)).toEqual({ redirect: "manual" });
  await db
    .update(externalApprovalPolicies)
    .set({ adopted: [connector.id], rules: [workspace, { ...workspace, class: undefined }] })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  await expect(
    verifyExternalReceipt(db, tenant.id, { ...call, class: undefined }, receipt),
  ).rejects.toThrow();
});

test("read_file Egress follows the connector that stored the file, else the workspace rule", async () => {
  const db = fixture.db;
  const [tenant] = await db
    .insert(tenants)
    .values({ slug: "file-egress", display_name: "file-egress" })
    .returning();
  if (!tenant) throw new Error("missing tenant");
  const [connector] = await db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      driver: "http",
      slug: "mail",
      display_name: "Mail",
      base_url: base,
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  const [stored, upload] = await db
    .insert(files)
    .values(
      ["stored.pdf", "upload.txt"].map((filename) => ({
        tenant_id: tenant.id,
        filename,
        storage_uri: `memory://${filename}`,
        status: "ready" as const,
      })),
    )
    .returning();
  if (!stored || !upload) throw new Error("missing files");
  await db.insert(fileLinks).values({
    tenant_id: tenant.id,
    file_id: stored.id,
    resource_type: "connector",
    resource_id: connector.id,
    role: "call_output",
  });

  expect(await resolveFileEgress(db, tenant.id, `fid_${stored.id}`)).toMatchObject({
    class: "egress",
    mode: "ask",
    connector_id: connector.id,
  });
  expect(await resolveFileEgress(db, tenant.id, upload.id)).toMatchObject({
    class: "egress",
    mode: "ask",
    scope: "workspace",
    connector_id: null,
    reason: "write_gate",
  });
  expect((await resolveFileEgress(db, tenant.id, "not-a-file"))?.mode).toBe("ask");

  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [
      { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
      { class: "egress", area: "http", connector_id: connector.id, operation: null, mode: "ask" },
    ],
  });
  expect(await resolveFileEgress(db, tenant.id, `fid_${stored.id}`)).toMatchObject({
    mode: "ask",
    scope: "connector",
  });
  expect(await resolveFileEgress(db, tenant.id, upload.id)).toMatchObject({
    mode: "allow",
    scope: "workspace",
    reason: "workspace_external_rule",
    rule_id: "egress|workspace|*|*",
  });
});
