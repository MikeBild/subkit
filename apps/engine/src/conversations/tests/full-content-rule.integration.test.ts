import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Db } from "../../db/client.ts";
import {
  auditLog,
  connectors,
  type ExternalApprovalRule,
  externalApprovalPolicies,
  users,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { connectorToolCall } from "../../identity/persistence/external-approval-policy.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { runConfirmGate } from "../confirmation.ts";

let fixture: TestDb;
let seq = 0;

beforeAll(async () => {
  fixture = await createTestDb("full_content_rule");
});
afterAll(async () => {
  await fixture?.cleanup();
});

async function workspace(rules: (connectorId: string) => ExternalApprovalRule[] | null) {
  const db = fixture.db as unknown as Db;
  seq += 1;
  const tenant = await seedTenant(fixture.db, { slug: `full-content-${seq}` });
  const [person] = await fixture.db
    .insert(users)
    .values({
      tenant_id: tenant.id,
      role_id: await builtinRoleId(fixture.db, "admin"),
      email: `reader-${seq}@example.test`,
    })
    .returning();
  const [mail] = await fixture.db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      slug: "mail",
      driver: "http",
      display_name: "Mail",
      environment: "prod",
      base_url: "https://mail.example.test/v1",
    })
    .returning();
  if (!person || !mail) throw new Error("seed failed");
  const chosen = rules(mail.id);
  if (chosen)
    await fixture.db
      .insert(externalApprovalPolicies)
      .values({ tenant_id: tenant.id, revision: 1, rules: chosen });
  const principal: ResolvedPrincipal = {
    provider: "test",
    kind: "user",
    id: person.id,
    tenant_id: tenant.id,
    roles: ["admin"],
  } as ResolvedPrincipal;
  async function gate(args: Record<string, unknown>) {
    const callArgs = { connector_id: mail!.id, ...args };
    const external = await connectorToolCall(db, tenant.id, "call_connector", callArgs);
    return runConfirmGate({
      ...(external ? { external_call: external } : {}),
      tool: "call_connector",
      category: "tenant_read",
      surface: "mcp",
      args: callArgs,
      db,
      tenant_id: tenant.id,
      principal,
      approval_tool: "call_connector",
      via: "mcp",
      record_surface: "mcp",
      conversation_id: null,
      actor_id: null,
      execution_mode: null,
      precheck: null,
      pause_blocked: false,
      confirmation_kind: null,
    });
  }
  return { tenant, mail, gate };
}

const workspaceAllow = (full?: boolean): ExternalApprovalRule => ({
  area: "workspace",
  connector_id: null,
  operation: null,
  mode: "allow",
  ...(full ? { full_content: true } : {}),
});

const fullRead = { method: "GET", path: "/threads/abc", response_mode: "full" };

describe("full read content under workspace approval rules", () => {
  test("a connector allow rule with full_content releases a full GET and audits it", async () => {
    const { tenant, mail, gate } = await workspace((id) => [
      workspaceAllow(),
      { area: "http", connector_id: id, operation: null, mode: "allow", full_content: true },
    ]);
    const result = await gate(fullRead);
    expect(result.kind).toBe("proceed");
    const [used] = await fixture.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenant.id),
          eq(auditLog.action, AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED),
        ),
      );
    expect(used?.metadata).toMatchObject({
      full_content: true,
      rule_ids: [`http|${mail.id}|*`],
      tool: "call_connector",
    });
  });

  test("a workspace allow rule with full_content covers every read connector", async () => {
    const { gate } = await workspace(() => [workspaceAllow(true)]);
    expect((await gate(fullRead)).kind).toBe("proceed");
  });

  test("a plain allow rule without full_content still asks for a full read", async () => {
    const { gate } = await workspace(() => [workspaceAllow()]);
    const result = await gate(fullRead);
    expect(result.kind).toBe("needs_confirm");
    expect(result.kind === "needs_confirm" && result.rule).toBe("full_read_content");
  });

  test("the plain allow rule still lets bounded reads through", async () => {
    const { gate } = await workspace(() => [workspaceAllow()]);
    expect((await gate({ method: "GET", path: "/threads/abc" })).kind).toBe("proceed");
    expect(
      (await gate({ method: "GET", path: "/threads/abc", response_mode: "sample" })).kind,
    ).toBe("proceed");
  });

  test("full_content never releases a full response of a write", async () => {
    const { gate } = await workspace(() => [workspaceAllow(true)]);
    const result = await gate({
      method: "POST",
      path: "/messages/send",
      body: { raw: "x" },
      response_mode: "full",
    });
    expect(result.kind).toBe("needs_confirm");
    expect(result.kind === "needs_confirm" && result.rule).not.toBe("full_read_content");
  });

  test("without any rule a full read asks", async () => {
    const { gate } = await workspace(() => null);
    expect((await gate(fullRead)).kind).toBe("needs_confirm");
  });

  test("an ask rule on the connector wins over a workspace full_content rule", async () => {
    const { gate } = await workspace((id) => [
      workspaceAllow(true),
      { area: "http", connector_id: id, operation: null, mode: "ask" },
    ]);
    const result = await gate(fullRead);
    expect(result.kind).toBe("needs_confirm");
    expect(result.kind === "needs_confirm" && result.rule).toBe("workspace_external_rule");
  });
});
