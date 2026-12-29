import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { browserSessionFromRequest } from "../auth/browser-session.ts";
import {
  auditLog,
  connectors,
  externalApprovalPolicies,
  sessions,
  toolApprovals,
  users,
} from "../db/schema/index.ts";
import {
  approvalRow,
  browserCookie,
  nextApprovalId,
  requester,
  server,
  setupToolApprovals,
} from "../http/tests/tool-approvals-fixtures.ts";
import { readExternalPolicy, resolveExternalPolicy } from "../identity/index.ts";
import { builtinRoleId } from "../rbac/roles.ts";
import { grantApproval, requestApproval } from "./approval.ts";

setupToolApprovals();
async function pending() {
  await server.db
    .update(users)
    .set({ role_id: await builtinRoleId(server.db, "admin") })
    .where(eq(users.id, server.userId));
  const session = await browserSessionFromRequest(
    new Request(server.baseUrl, { headers: { cookie: browserCookie } }),
  );
  if (!session) throw new Error("missing session");
  const [connector] = await server.db
    .insert(connectors)
    .values({
      tenant_id: server.tenantId,
      slug: `egress-${nextApprovalId()}`,
      display_name: "Mail",
      driver: "http",
      base_url: "https://mail.example.test",
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  const policy = await readExternalPolicy(server.db, server.tenantId);
  const approval_id = nextApprovalId();
  const { approval_url } = await requestApproval({
    db: server.db,
    principal: requester,
    approval_id,
    tool: "call_connector",
    surface: "mcp",
    via: "mcp",
    reason: "workspace_external_rule",
    execution_mode: "prod",
    args: { connector_id: connector.id, method: "GET", path: "/messages", response_mode: "full" },
    confirmation_reason: {
      class: "egress",
      rule_id: "egress:workspace:*:*",
      scope: "workspace",
      change_url: "/cockpit/settings?area=rules",
    },
    egress_target: {
      class: "egress",
      area: "http",
      connector_id: connector.id,
      operation: "GET https://mail.example.test/messages",
      revision: policy.revision,
    },
  });
  return {
    approval_url,
    db: server.db,
    tenant_id: server.tenantId,
    approval_id,
    granted_by_user_id: server.userId,
    via: "portal" as const,
    egress_session_id: session.session_id,
    connector,
  };
}

test("durable Egress approval grants the pending call and an audited exact action without changing other rows", async () => {
  const input = await pending();
  const before = await readExternalPolicy(server.db, server.tenantId);
  expect(await grantApproval(input)).toMatchObject({ ok: true });
  const policy = await readExternalPolicy(server.db, server.tenantId);
  expect(policy.rules).toEqual([
    ...before.rules,
    {
      class: "egress",
      area: "http",
      connector_id: input.connector.id,
      operation: "GET https://mail.example.test/messages",
      mode: "allow",
    },
  ]);
  expect(policy.revision).toBe(before.revision + 1);
  expect((await approvalRow(input.approval_id))?.granted_at).not.toBeNull();
  const call = {
    class: "egress" as const,
    connector_id: input.connector.id,
    method: "GET",
    path: "/messages",
  };
  expect(await resolveExternalPolicy(server.db, server.tenantId, call)).toMatchObject({
    mode: "allow",
    scope: "action",
  });
  expect(
    await resolveExternalPolicy(server.db, server.tenantId, { ...call, path: "/other" }),
  ).toMatchObject({ mode: "ask" });
  const audits = await server.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, "workspace.external_approvals_changed"));
  expect(
    audits.some(
      (row) =>
        row.actor_id === server.userId &&
        (row.metadata as { approval_id?: string } | null)?.approval_id === input.approval_id,
    ),
  ).toBe(true);
  expect(await grantApproval(input)).toMatchObject({ ok: false });
  expect((await readExternalPolicy(server.db, server.tenantId)).revision).toBe(policy.revision);
  await server.db
    .update(externalApprovalPolicies)
    .set({ rules: before.rules, revision: policy.revision + 1 })
    .where(eq(externalApprovalPolicies.tenant_id, server.tenantId));
  expect(await resolveExternalPolicy(server.db, server.tenantId, call)).toMatchObject({
    mode: "ask",
  });
});

for (const invalid of ["member", "session", "stale", "connector"] as const)
  test(`durable Egress refuses ${invalid} without deciding or changing rules`, async () => {
    const input = await pending();
    if (invalid === "member")
      await server.db
        .update(users)
        .set({ role_id: await builtinRoleId(server.db, "member") })
        .where(eq(users.id, server.userId));
    if (invalid === "session") input.egress_session_id = nextApprovalId();
    if (invalid === "stale")
      await server.db
        .update(externalApprovalPolicies)
        .set({ revision: 999 })
        .where(eq(externalApprovalPolicies.tenant_id, server.tenantId));
    if (invalid === "connector")
      await server.db
        .update(connectors)
        .set({ base_url: "https://changed.example.test" })
        .where(eq(connectors.id, input.connector.id));
    const before = await readExternalPolicy(server.db, server.tenantId);
    expect(await grantApproval(input)).toMatchObject({ ok: false });
    expect((await approvalRow(input.approval_id))?.granted_at).toBeNull();
    expect(await readExternalPolicy(server.db, server.tenantId)).toEqual(before);
  });

test("portal offers a durable Egress choice and persists it through the CSRF-protected decision", async () => {
  const input = await pending();
  if (!input.approval_url) throw new Error("missing URL");
  const page = await fetch(input.approval_url, { headers: { cookie: browserCookie } });
  const html = await page.text();
  expect(html).toContain('value="always"');
  expect(html).toContain("Pass on complete data?");
  const csrf = /name="csrf_token" value="([^"]+)"/.exec(html)?.[1] ?? "";
  const grant = new URL(input.approval_url).searchParams.get("grant")!;
  const post = (token: string) =>
    fetch(`${server.baseUrl}/v1/tool-approvals/decide`, {
      method: "POST",
      headers: { cookie: browserCookie, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant, decision: "always", csrf_token: token }),
    });
  await post("bad");
  expect((await approvalRow(input.approval_id))?.granted_at).toBeNull();
  const accepted = await post(csrf);
  expect(accepted.status).toBe(200);
  expect(await accepted.text()).toContain("SubKit now passes on this data without asking");
  expect((await approvalRow(input.approval_id))?.granted_at).not.toBeNull();
  expect((await readExternalPolicy(server.db, server.tenantId)).rules).toContainEqual({
    class: "egress",
    area: "http",
    connector_id: input.connector.id,
    operation: "GET https://mail.example.test/messages",
    mode: "allow",
  });
});

for (const invalid of ["cross_tenant", "expired", "revoked", "legacy", "used"] as const)
  test(`durable Egress refuses ${invalid} approvals and sessions`, async () => {
    const input = await pending();
    const row = await approvalRow(input.approval_id);
    if (!row) throw new Error("missing approval");
    if (invalid === "cross_tenant") input.tenant_id = nextApprovalId();
    if (invalid === "expired")
      await server.db
        .update(toolApprovals)
        .set({ expires_at: new Date(0) })
        .where(eq(toolApprovals.id, input.approval_id));
    if (invalid === "used")
      await server.db
        .update(toolApprovals)
        .set({ consumed_at: new Date(1_700_000_000_000) })
        .where(eq(toolApprovals.id, input.approval_id));
    if (invalid === "legacy")
      await server.db
        .update(toolApprovals)
        .set({ preview_ciphertext: null, preview_iv: null, preview_auth_tag: null })
        .where(eq(toolApprovals.id, input.approval_id));
    if (invalid === "revoked")
      await server.db
        .update(sessions)
        .set({ revoked_at: new Date(1_700_000_000_000) })
        .where(eq(sessions.id, input.egress_session_id));
    const before = await readExternalPolicy(server.db, server.tenantId);
    try {
      expect(await grantApproval(input)).toMatchObject({ ok: false });
      expect((await approvalRow(input.approval_id))?.granted_at).toBeNull();
      expect(await readExternalPolicy(server.db, server.tenantId)).toEqual(before);
    } finally {
      if (invalid === "revoked")
        await server.db
          .update(sessions)
          .set({ revoked_at: null })
          .where(eq(sessions.id, input.egress_session_id));
    }
  });

test("durable Egress rolls back the grant, policy and audits together on storage failure", async () => {
  const input = await pending();
  const before = await readExternalPolicy(server.db, server.tenantId);
  await expect(
    server.db.transaction(async (tx) => {
      expect(await grantApproval({ ...input, db: tx })).toMatchObject({ ok: true });
      throw new Error("transaction storage failure");
    }),
  ).rejects.toThrow("transaction storage failure");
  expect((await approvalRow(input.approval_id))?.granted_at).toBeNull();
  expect(await readExternalPolicy(server.db, server.tenantId)).toEqual(before);
  const audits = await server.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.resource_id, input.approval_id));
  expect(audits.map((row) => row.action)).toEqual(["approval.requested"]);
});

test("a member cannot use a forged durable portal submission", async () => {
  const input = await pending();
  await server.db
    .update(users)
    .set({ role_id: await builtinRoleId(server.db, "member") })
    .where(eq(users.id, server.userId));
  if (!input.approval_url) throw new Error("missing URL");
  const html = await (
    await fetch(input.approval_url, { headers: { cookie: browserCookie } })
  ).text();
  expect(html).not.toContain('value="always"');
  const csrf = /name="csrf_token" value="([^"]+)"/.exec(html)?.[1] ?? "";
  const before = await readExternalPolicy(server.db, server.tenantId);
  const response = await fetch(`${server.baseUrl}/v1/tool-approvals/decide`, {
    method: "POST",
    headers: { cookie: browserCookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant: new URL(input.approval_url).searchParams.get("grant")!,
      decision: "always",
      csrf_token: csrf,
    }),
  });
  expect(response.status).toBe(400);
  expect((await approvalRow(input.approval_id))?.granted_at).toBeNull();
  expect(await readExternalPolicy(server.db, server.tenantId)).toEqual(before);
});

test("concurrent durable submissions create one decision and one revision", async () => {
  const input = await pending();
  const before = await readExternalPolicy(server.db, server.tenantId);
  const results = await Promise.all([grantApproval(input), grantApproval(input)]);
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect((await readExternalPolicy(server.db, server.tenantId)).revision).toBe(before.revision + 1);
});
