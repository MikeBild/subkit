import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, tenants, toolApprovals, users } from "../../db/schema/index.ts";
import {
  changeMcpChangesWithoutGrant,
  MCP_CHANGES_POLICY,
  mcpChangesWithoutGrant,
} from "../../identity/index.ts";
import { readSetupPreferences, writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { decryptPreview } from "../approval-portal.ts";
import { dispatchTool } from "../dispatcher.ts";
import { buildRegistry, type ToolProvider } from "../registry.ts";
import type { ToolDescriptor } from "../types.ts";
import { dbPrincipal, testDb, useDispatcherDb } from "./dispatcher-fixtures.ts";

useDispatcherDb();

const descriptor = (name: string): ToolDescriptor => ({
  name,
  description: name,
  category: "tenant_write",
  inputSchema: { type: "object" },
});

function registry(runs: string[]) {
  const names = [
    "save_task",
    "update_workflow",
    "create_knowledge_source",
    "delete_workflow",
    "update_connector",
  ];
  const provider: ToolProvider = {
    name: "ChangeProvider",
    list: () => names.map(descriptor),
    resolve: (name) =>
      names.includes(name)
        ? {
            descriptor: descriptor(name),
            executor: {
              kind: "static",
              tool: { name, inputSchema: { type: "object" } },
              toolName: name,
              invoke: async () => {
                runs.push(name);
                return { status: "ok", data: {} };
              },
            },
          }
        : undefined,
  };
  return buildRegistry([provider]);
}

async function person(email: string) {
  const tenant_id = dbPrincipal().tenant_id;
  const [row] = await testDb.db
    .insert(users)
    .values({ tenant_id, email, role_id: await builtinRoleId(testDb.db, "admin") })
    .returning({ id: users.id });
  if (!row) throw new Error("test user was not created");
  return dbPrincipal({ id: row.id, kind: "user" });
}

async function setOptOut(on: boolean, actor_id: string) {
  await changeMcpChangesWithoutGrant(testDb.db, {
    tenant_id: dbPrincipal().tenant_id,
    next: on,
    actor_id,
  });
}

async function call(
  principal: ReturnType<typeof dbPrincipal>,
  name: string,
  args: Record<string, unknown>,
) {
  const runs: string[] = [];
  const envelope = await dispatchTool(
    { registry: registry(runs), db: testDb.db, principal, mcpMode: "admin" },
    { surface: "mcp", name, args },
  );
  return { envelope, runs };
}

async function skippedRows(tool: string) {
  return testDb.db
    .select({ metadata: auditLog.metadata, actor_id: auditLog.actor_id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, dbPrincipal().tenant_id),
        eq(auditLog.action, "approval.skipped_by_policy"),
      ),
    )
    .then((rows) => rows.filter((row) => (row.metadata as { tool?: string }).tool === tool));
}

async function grantAction(envelope: Awaited<ReturnType<typeof dispatchTool>>) {
  if (envelope.status !== "needs_confirm") throw new Error("expected a grant");
  const [row] = await testDb.db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.id, envelope.confirm.tool_call_id));
  if (!row) throw new Error("grant row missing");
  return decryptPreview(row)?.action ?? null;
}

describe("tools/dispatcher — reversible SubKit changes from AI clients", () => {
  test("the workspace default stays off and a reversible change still asks", async () => {
    const principal = await person("default@test.local");
    expect(await mcpChangesWithoutGrant(testDb.db, principal.tenant_id)).toBe(false);
    const { envelope, runs } = await call(principal, "save_task", { name: "Morning digest" });
    expect(envelope.status).toBe("needs_confirm");
    expect(runs).toEqual([]);
    expect(await skippedRows("save_task")).toEqual([]);
    expect(await grantAction(envelope)).toMatchObject({
      always_asks: false,
      mcp_change_setting: true,
    });
  });

  test("switching the setting on is audited with the policy name", async () => {
    const admin = await person("admin-switch@test.local");
    await setOptOut(true, admin.id);
    const [row] = await testDb.db
      .select({ before: auditLog.before, after: auditLog.after, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, admin.tenant_id),
          eq(auditLog.action, "workspace.mcp_change_approvals_changed"),
        ),
      );
    expect(row?.before).toEqual({ mcp_changes_without_grant: false });
    expect(row?.after).toEqual({ mcp_changes_without_grant: true });
    expect(row?.metadata).toMatchObject({ policy: MCP_CHANGES_POLICY });
  });

  test("with the setting on a reversible change runs without a grant and is audited", async () => {
    const principal = await person("opt-out@test.local");
    await setOptOut(true, principal.id);
    const { envelope, runs } = await call(principal, "update_workflow", {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Renamed",
    });
    expect(envelope.status).not.toBe("needs_confirm");
    expect(runs).toEqual(["update_workflow"]);
    const policySkips = await testDb.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, principal.tenant_id),
          eq(auditLog.action, "tool_policy.confirmation_skipped"),
        ),
      );
    expect(policySkips).toContainEqual(
      expect.objectContaining({
        actor_id: principal.id,
        metadata: expect.objectContaining({
          class: "write",
          rule_id: MCP_CHANGES_POLICY,
          actor: principal.id,
        }),
      }),
    );
    const [row] = await skippedRows("update_workflow");
    expect(row?.actor_id).toBe(principal.id);
    expect(row?.metadata).toMatchObject({
      tool: "update_workflow",
      via: "mcp",
      reason: "reversible_change",
      policy: MCP_CHANGES_POLICY,
      target_kind: "workflow",
      target_id: "11111111-1111-4111-8111-111111111111",
    });
  });

  test("with the setting on a preparation write no longer asks only because of the default", async () => {
    const principal = await person("preparation@test.local");
    await setOptOut(true, principal.id);
    const { envelope, runs } = await call(principal, "create_knowledge_source", { name: "Notes" });
    expect(envelope.status).not.toBe("needs_confirm");
    expect(runs).toEqual(["create_knowledge_source"]);
    expect(await skippedRows("create_knowledge_source")).toHaveLength(1);
  });

  test("with the setting on a destructive change still asks", async () => {
    const principal = await person("destructive@test.local");
    await setOptOut(true, principal.id);
    for (const tool of ["delete_workflow", "update_connector"]) {
      const { envelope, runs } = await call(principal, tool, {
        id: "22222222-2222-4222-8222-222222222222",
      });
      expect(envelope.status).toBe("needs_confirm");
      expect(runs).toEqual([]);
      expect(await skippedRows(tool)).toEqual([]);
      const action = await grantAction(envelope);
      expect(action?.always_asks).toBe(true);
      expect(action?.mcp_change_setting).toBeUndefined();
    }
  });

  test("with the setting on “Ask before writing” still asks", async () => {
    const principal = await person("ask-first@test.local");
    await setOptOut(true, principal.id);
    const owner = { tenant_id: principal.tenant_id, user_id: principal.id };
    expect((await readSetupPreferences(testDb.db, owner)).ask_before_writing_chosen).toBe(false);
    await writeSetupPreferences(
      testDb.db,
      { tenant_id: principal.tenant_id, user_id: principal.id },
      { ask_before_writing: true },
    );
    expect((await readSetupPreferences(testDb.db, owner)).ask_before_writing_chosen).toBe(true);
    const { envelope, runs } = await call(principal, "save_task", { name: "Asks first" });
    expect(envelope.status).toBe("needs_confirm");
    if (envelope.status === "needs_confirm")
      expect(envelope.confirm.reason.rule_id).toBe("ask_before_writing");
    expect(runs).toEqual([]);
  });

  test("with the setting on inputs with credentials still ask", async () => {
    const principal = await person("credential@test.local");
    await setOptOut(true, principal.id);
    for (const args of [
      { name: "Digest", config: { api_key: "plain-value-that-is-a-key" } },
      { name: "Digest", note: "use ghp_0123456789abcdefghijklmnopqrstuvwxyzAB as token" },
    ]) {
      const { envelope, runs } = await call(principal, "save_task", args);
      expect(envelope.status).toBe("needs_confirm");
      if (envelope.status === "needs_confirm")
        expect(envelope.confirm.reason.rule_id).toBe("inline_credential");
      expect(runs).toEqual([]);
    }
  });

  test("switching it off again restores the grant", async () => {
    const principal = await person("off-again@test.local");
    await setOptOut(true, principal.id);
    await setOptOut(false, principal.id);
    const [tenant] = await testDb.db
      .select({ on: tenants.mcp_changes_without_grant })
      .from(tenants)
      .where(eq(tenants.id, principal.tenant_id));
    expect(tenant?.on).toBe(false);
    const { envelope } = await call(principal, "save_task", { name: "Off again" });
    expect(envelope.status).toBe("needs_confirm");
  });
});
