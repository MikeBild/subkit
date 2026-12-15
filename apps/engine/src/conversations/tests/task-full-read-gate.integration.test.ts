import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/index.ts";
import {
  auditLog,
  connectors,
  externalApprovalPolicies,
  toolApprovals,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { envelopeToMcpResponse } from "../../mcp/adapter.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { decryptPreview } from "../../tools/approval-portal.ts";
import { dispatchTool } from "../../tools/dispatcher.ts";
import { buildRegistry, type ToolProvider } from "../../tools/registry.ts";
import { type ConfirmGateInput, runConfirmGate } from "../confirmation.ts";

let fixture: TestDb;
beforeAll(async () => {
  fixture = await createTestDb("task_full_read_gate");
});
afterAll(async () => {
  await fixture?.cleanup();
});

test("bug #1366: task full reads follow Allow while external reads and transfer guards still ask", async () => {
  const { db } = fixture;
  const tenant = await seedTenant(db, { slug: "task-full" });
  const [connector] = await db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      slug: "mail",
      display_name: "Mail",
      driver: "http",
      base_url: "https://mail.example.test",
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  await db.insert(externalApprovalPolicies).values({
    tenant_id: tenant.id,
    revision: 1,
    rules: [{ area: "workspace", connector_id: null, operation: null, mode: "allow" }],
  });
  const input: ConfirmGateInput = {
    db,
    tenant_id: tenant.id,
    principal: {
      provider: "test",
      kind: "system_account",
      id: tenant.id,
      tenant_id: tenant.id,
      roles: [],
    },
    tool: "call_connector",
    approval_tool: "call_connector",
    category: "tenant_read",
    surface: "chat",
    record_surface: "web",
    via: "chat",
    task_run: true,
    args: { connector_id: connector.id, method: "GET", path: "/threads/1", response_mode: "full" },
    external_call: { connector_id: connector.id, method: "GET", path: "/threads/1" },
    conversation_id: null,
    actor_id: null,
    execution_mode: null,
    precheck: null,
    pause_blocked: true,
    confirmation_kind: "external_write",
  };
  expect((await runConfirmGate(input)).kind).toBe("proceed");
  for (const overrides of [
    { task_run: false, surface: "mcp" as const, via: "mcp" as const },
    { execution_data_transfer: true },
    { overrides: { call_connector: "confirm_before_execution" as const } },
  ]) {
    const result = await runConfirmGate({ ...input, ...overrides });
    expect(result.kind).toBe("duplicate_pending");
    expect(result.record.rule).not.toBe("workspace_external_rule");
  }
});

test("bug #1366: trusted external Full reads require Egress Allow while browser conversations do not", async () => {
  const { db } = fixture;
  const tenant = await seedTenant(db, { slug: "egress-full" });
  const [connector] = await db
    .insert(connectors)
    .values({
      tenant_id: tenant.id,
      slug: "mail",
      display_name: "Mail",
      driver: "http",
      base_url: "https://mail.example.test",
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  const operational = {
    area: "workspace" as const,
    connector_id: null,
    operation: null,
    mode: "allow" as const,
  };
  await db
    .insert(externalApprovalPolicies)
    .values({ tenant_id: tenant.id, revision: 1, rules: [operational] });
  const input: ConfirmGateInput = {
    db,
    tenant_id: tenant.id,
    principal: {
      provider: "test",
      kind: "system_account",
      id: tenant.id,
      tenant_id: tenant.id,
      roles: [],
      auth_source: { kind: "api_key", api_key_id: tenant.id, credential_version: "1" },
    },
    tool: "call_connector",
    approval_tool: "call_connector",
    category: "tenant_read",
    surface: "mcp",
    record_surface: "mcp",
    via: "mcp",
    args: { connector_id: connector.id, method: "GET", path: "/threads/1", response_mode: "full" },
    external_call: { connector_id: connector.id, method: "GET", path: "/threads/1" },
    conversation_id: null,
    actor_id: null,
    execution_mode: null,
    precheck: null,
    pause_blocked: true,
    confirmation_kind: "external_write",
  };
  const callers = [
    input,
    { ...input, via: "api" as const },
    {
      ...input,
      via: "chat" as const,
      surface: "chat" as const,
      principal: {
        ...input.principal!,
        auth_source: {
          kind: "mcp_oauth" as const,
          access_token_id: tenant.id,
          client_id: "external-client",
        },
      },
    },
  ];
  for (const caller of callers)
    expect((await runConfirmGate(caller)).kind).toBe("duplicate_pending");
  let executions = 0;
  const descriptor = {
    name: "call_connector",
    description: "Read mail",
    category: "tenant_read" as const,
    inputSchema: { type: "object" },
  };
  const provider: ToolProvider = {
    name: "synthetic-mail",
    list: () => [descriptor],
    resolve: () => ({
      descriptor,
      executor: {
        kind: "static",
        tool: { name: "call_connector", inputSchema: { type: "object" } },
        toolName: "call_connector",
        invoke: async () => {
          executions++;
          return { status: "ok", data: { subject: "Synthetic mail" } };
        },
      },
    }),
  };
  const dispatch = () =>
    dispatchTool(
      { db, principal: input.principal!, registry: buildRegistry([provider]), mcpMode: "admin" },
      { surface: "mcp", name: "call_connector", args: input.args },
    );
  const externalPending = envelopeToMcpResponse(await dispatch());
  expect(JSON.parse(externalPending.content[0]!.text)).toMatchObject({
    status: "needs_confirm",
    reason: { class: "egress", rule_id: "egress|workspace|*|*", scope: "workspace" },
  });
  expect(executions).toBe(0);
  const pending = await runConfirmGate({ ...input, pause_blocked: false });
  expect(pending).toMatchObject({
    kind: "needs_confirm",
    reason: {
      class: "egress",
      rule_id: "egress|workspace|*|*",
      scope: "workspace",
      change_url: "/cockpit/settings?area=rules&rule_id=egress%7Cworkspace%7C*%7C*",
    },
  });
  if (pending.kind !== "needs_confirm" || !pending.approval_id) throw new Error("missing approval");
  const [approval] = await db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.id, pending.approval_id));
  if (!approval) throw new Error("missing approval row");
  expect(decryptPreview(approval)?.action).toMatchObject({
    confirmation_reason: pending.reason,
    egress_target: {
      class: "egress",
      area: "http",
      connector_id: connector.id,
      operation: "GET https://mail.example.test/threads/1",
      revision: 1,
    },
  });
  for (const [scope, target, ruleId] of [
    ["driver", { area: "http", connector_id: null, operation: null }, "egress|http|*|*"],
    [
      "connector",
      { area: "http", connector_id: connector.id, operation: null },
      `egress|http|${connector.id}|*`,
    ],
    [
      "action",
      {
        area: "http",
        connector_id: connector.id,
        operation: "GET https://mail.example.test/threads/1",
      },
      `egress|http|${connector.id}|GET https://mail.example.test/threads/1`,
    ],
  ] as const) {
    await db
      .update(externalApprovalPolicies)
      .set({ rules: [operational, { ...target, class: "egress", mode: "ask" }] })
      .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
    const result = await runConfirmGate({ ...input, pause_blocked: false });
    expect(result).toMatchObject({
      kind: "needs_confirm",
      reason: {
        class: "egress",
        rule_id: ruleId,
        scope,
        change_url: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(ruleId)}`,
      },
    });
  }
  const guarded = await runConfirmGate({
    ...input,
    pause_blocked: false,
    args: { ...input.args, response_mode: "sample", egress_target: { class: "egress" } },
    overrides: { call_connector: "confirm_before_execution" },
  });
  if (guarded.kind !== "needs_confirm" || !guarded.approval_id)
    throw new Error("missing guarded approval");
  const [guardRow] = await db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.id, guarded.approval_id));
  if (!guardRow) throw new Error("missing guard row");
  expect(decryptPreview(guardRow)?.action?.confirmation_reason).toMatchObject({
    class: "guard",
    scope: "builtin",
  });
  expect(decryptPreview(guardRow)?.action?.egress_target).toBeUndefined();
  await db
    .update(externalApprovalPolicies)
    .set({ rules: [operational] })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  expect(
    (await runConfirmGate({ ...input, args: { ...input.args, response_mode: "shape" } })).kind,
  ).toBe("proceed");
  const browser = {
    ...input,
    via: "chat" as const,
    surface: "chat" as const,
    principal: {
      ...input.principal!,
      auth_source: { kind: "browser_session" as const, session_id: tenant.id },
    },
  };
  expect((await runConfirmGate(browser)).kind).toBe("proceed");
  await db
    .update(externalApprovalPolicies)
    .set({ rules: [operational, { ...operational, class: "egress" }] })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  for (const caller of callers) expect((await runConfirmGate(caller)).kind).toBe("proceed");
  const externalAllowed = envelopeToMcpResponse(await dispatch());
  expect(JSON.parse(externalAllowed.content[0]!.text)).toEqual({ subject: "Synthetic mail" });
  expect(executions).toBe(1);
  const skips = await db
    .select()
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, tenant.id),
        eq(auditLog.action, AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED),
      ),
    );
  expect(
    skips.some(
      (event) =>
        event.actor_id === tenant.id &&
        (event.metadata as Record<string, unknown>).class === "egress" &&
        (event.metadata as Record<string, unknown>).rule_id === "egress|workspace|*|*",
    ),
  ).toBe(true);
  expect(
    skips.some(
      (event) =>
        event.actor_id === tenant.id &&
        (event.metadata as Record<string, unknown>).class === "read" &&
        (event.metadata as Record<string, unknown>).rule_id === "workspace|*|*" &&
        (event.metadata as Record<string, unknown>).actor === tenant.id,
    ),
  ).toBe(true);
  for (const overrides of [
    { execution_data_transfer: true },
    { overrides: { call_connector: "confirm_before_execution" as const } },
  ]) {
    const result = await runConfirmGate({ ...input, ...overrides });
    expect(result.kind).toBe("duplicate_pending");
    expect(result.record.rule).not.toBe("workspace_external_rule");
  }
  await db
    .update(externalApprovalPolicies)
    .set({
      rules: [
        { ...operational, mode: "ask" },
        { ...operational, class: "egress" },
      ],
    })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  expect((await runConfirmGate(input)).kind).toBe("duplicate_pending");
  await db
    .update(externalApprovalPolicies)
    .set({ rules: [operational] })
    .where(eq(externalApprovalPolicies.tenant_id, tenant.id));
  expect((await runConfirmGate(input)).kind).toBe("duplicate_pending");
});
