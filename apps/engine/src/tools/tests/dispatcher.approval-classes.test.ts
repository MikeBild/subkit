import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { runConfirmGate } from "../../conversations/confirmation.ts";
import { auditLog, conversations, tenants, toolApprovals, users } from "../../db/schema/index.ts";
import {
  APPROVAL_CLASS_OF_TOOL,
  APPROVAL_CLASSES_POLICY,
  type ApprovalClassModes,
  type ApprovalProfile,
  changeApprovalClasses,
  PROFILE_MODES,
  readApprovalClasses,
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
  const names = Object.keys(APPROVAL_CLASS_OF_TOOL);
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

async function setModes(next: ApprovalClassModes | ApprovalProfile, actor_id: string) {
  await changeApprovalClasses(testDb.db, {
    tenant_id: dbPrincipal().tenant_id,
    next,
    actor_id,
  });
}

const ALL_ALLOWED: ApprovalClassModes = { ...PROFILE_MODES.quick, delete_revoke: "allow" };

const ARGS = { id: "22222222-2222-4222-8222-222222222222", name: "Example" };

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

describe("tools/dispatcher — kinds of confirmation set per workspace", () => {
  beforeEach(async () => {
    await testDb.db
      .update(tenants)
      .set({ approval_classes: {} })
      .where(eq(tenants.id, dbPrincipal().tenant_id));
  });

  test("a new workspace uses the standard profile: sign-in runs, every other kind asks", async () => {
    const principal = await person("default@test.local");
    expect(await readApprovalClasses(testDb.db, principal.tenant_id)).toEqual(
      PROFILE_MODES.standard,
    );
    const signIn = await call(principal, "authenticate_oauth", ARGS);
    expect(signIn.envelope.status).not.toBe("needs_confirm");
    expect(signIn.runs).toEqual(["authenticate_oauth"]);
    for (const tool of ["save_task", "update_connector", "edit_role", "rerun_execution"]) {
      const { envelope, runs } = await call(principal, tool, ARGS);
      expect(envelope.status).toBe("needs_confirm");
      expect(runs).toEqual([]);
      expect(await grantAction(envelope)).toMatchObject({
        approval_class: APPROVAL_CLASS_OF_TOOL[tool],
      });
    }
  });

  test("changing the kinds is audited with before, after and the policy name", async () => {
    const admin = await person("admin-switch@test.local");
    await setModes(PROFILE_MODES.quick, admin.id);
    const [row] = await testDb.db
      .select({ before: auditLog.before, after: auditLog.after, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, admin.tenant_id),
          eq(auditLog.action, "workspace.approval_classes_changed"),
        ),
      );
    expect(row?.before).toEqual({ approval_classes: PROFILE_MODES.standard });
    expect(row?.after).toEqual({ approval_classes: PROFILE_MODES.quick });
    expect(row?.metadata).toMatchObject({ policy: APPROVAL_CLASSES_POLICY });
  });

  test("every switchable tool runs without a grant once its kind is allowed, and is audited", async () => {
    const principal = await person("quick@test.local");
    await setModes(ALL_ALLOWED, principal.id);
    const switchable = Object.entries(APPROVAL_CLASS_OF_TOOL).filter(
      ([, kind]) => kind in PROFILE_MODES.quick,
    );
    expect(switchable.length).toBeGreaterThan(30);
    for (const [tool, kind] of switchable) {
      const { envelope, runs } = await call(principal, tool, ARGS);
      expect({ tool, status: envelope.status }).not.toEqual({ tool, status: "needs_confirm" });
      expect(runs).toEqual([tool]);
      const [row] = await skippedRows(tool);
      expect(row?.metadata).toMatchObject({
        tool,
        via: "mcp",
        reason: kind,
        policy: APPROVAL_CLASSES_POLICY,
      });
    }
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
        metadata: expect.objectContaining({
          rule_id: `${APPROVAL_CLASSES_POLICY}.settings_rights`,
          tool: "edit_role",
        }),
      }),
    );
  });

  test("each kind only covers its own tools", async () => {
    const principal = await person("one-kind@test.local");
    await setModes({ ...PROFILE_MODES.careful, connector_changes: "allow" }, principal.id);
    expect((await call(principal, "update_connector", ARGS)).runs).toEqual(["update_connector"]);
    for (const tool of ["save_task", "authenticate_oauth", "edit_role", "abort_task_run"]) {
      const { envelope } = await call(principal, tool, ARGS);
      expect(envelope.status).toBe("needs_confirm");
    }
  });

  test("the careful profile asks for sign-in too", async () => {
    const principal = await person("careful@test.local");
    await setModes(PROFILE_MODES.careful, principal.id);
    const { envelope, runs } = await call(principal, "authenticate_oauth", ARGS);
    expect(envelope.status).toBe("needs_confirm");
    expect(runs).toEqual([]);
  });

  test("no profile lets deleting, revoking or creating credentials run", async () => {
    const principal = await person("fixed@test.local");
    await setModes("quick", principal.id);
    for (const [tool, kind] of Object.entries(APPROVAL_CLASS_OF_TOOL)) {
      if (kind !== "delete_revoke" && kind !== "credentials") continue;
      const before = await skippedRows(tool);
      const { envelope, runs } = await call(principal, tool, ARGS);
      expect({ tool, status: envelope.status }).toEqual({ tool, status: "needs_confirm" });
      expect(runs).toEqual([]);
      expect(await skippedRows(tool)).toEqual(before);
      expect(await grantAction(envelope)).toMatchObject({ approval_class: kind });
    }
  });

  test("creating credentials asks even when deleting is allowed", async () => {
    const principal = await person("credentials-fixed@test.local");
    await setModes(ALL_ALLOWED, principal.id);
    const { envelope, runs } = await call(principal, "create_api_key", ARGS);
    expect(envelope.status).toBe("needs_confirm");
    expect(runs).toEqual([]);
  });

  test("picking quick keeps an allowed deletion; careful and standard set it back to ask", async () => {
    const principal = await person("profile-delete@test.local");
    const stored = () => readApprovalClasses(testDb.db, principal.tenant_id);
    for (const reset of ["standard", "careful"] as const) {
      await setModes({ ...PROFILE_MODES.standard, delete_revoke: "allow" }, principal.id);
      await setModes("quick", principal.id);
      expect(await stored()).toEqual(ALL_ALLOWED);
      await setModes(reset, principal.id);
      expect(await stored()).toEqual(PROFILE_MODES[reset]);
    }
  });

  test("a person who chose “Ask before writing” is still asked; following the workspace again restores it", async () => {
    const principal = await person("ask-first@test.local");
    await setModes(PROFILE_MODES.quick, principal.id);
    const owner = { tenant_id: principal.tenant_id, user_id: principal.id };
    expect((await readSetupPreferences(testDb.db, owner)).ask_before_writing_chosen).toBe(false);
    await writeSetupPreferences(testDb.db, owner, { ask_before_writing: true });
    expect((await readSetupPreferences(testDb.db, owner)).ask_before_writing_chosen).toBe(true);
    const { envelope, runs } = await call(principal, "save_task", { name: "Asks first" });
    expect(envelope.status).toBe("needs_confirm");
    if (envelope.status === "needs_confirm")
      expect(envelope.confirm.reason.rule_id).toBe("ask_before_writing");
    expect(runs).toEqual([]);
    await writeSetupPreferences(testDb.db, owner, { ask_before_writing: null });
    expect((await readSetupPreferences(testDb.db, owner)).ask_before_writing_chosen).toBe(false);
    expect((await call(principal, "save_task", { name: "Follows" })).runs).toEqual(["save_task"]);
  });

  test("a person who chose not to be asked follows the workspace kinds", async () => {
    const principal = await person("chose-off@test.local");
    const owner = { tenant_id: principal.tenant_id, user_id: principal.id };
    await writeSetupPreferences(testDb.db, owner, { ask_before_writing: false });
    expect((await call(principal, "authenticate_oauth", ARGS)).runs).toEqual([
      "authenticate_oauth",
    ]);
    expect((await call(principal, "save_task", ARGS)).envelope.status).toBe("needs_confirm");
  });

  test("inputs with credentials still ask even when the kind is allowed", async () => {
    const principal = await person("credential@test.local");
    await setModes(PROFILE_MODES.quick, principal.id);
    for (const [tool, args] of [
      ["save_task", { name: "Digest", config: { api_key: "plain-value-that-is-a-key" } }],
      ["save_task", { name: "Digest", note: "use ghp_0123456789abcdefghijklmnopqrstuvwxyzAB" }],
      ["update_connector", { id: ARGS.id, config: { token: "plain-token-value-12345" } }],
    ] as const) {
      const { envelope, runs } = await call(principal, tool, args);
      expect(envelope.status).toBe("needs_confirm");
      if (envelope.status === "needs_confirm")
        expect(envelope.confirm.reason.rule_id).toBe("inline_credential");
      expect(runs).toEqual([]);
      expect(await grantAction(envelope)).toMatchObject({ approval_class: "credentials" });
    }
  });

  test("setting a kind back to ask restores the grant", async () => {
    const principal = await person("off-again@test.local");
    await setModes(PROFILE_MODES.quick, principal.id);
    await setModes(PROFILE_MODES.careful, principal.id);
    const [tenant] = await testDb.db
      .select({ modes: tenants.approval_classes })
      .from(tenants)
      .where(eq(tenants.id, principal.tenant_id));
    expect(tenant?.modes).toEqual(PROFILE_MODES.careful);
    const { envelope } = await call(principal, "save_task", { name: "Off again" });
    expect(envelope.status).toBe("needs_confirm");
  });
});

describe("runConfirmGate — the same kinds apply on every channel", () => {
  beforeEach(async () => {
    await testDb.db
      .update(tenants)
      .set({ approval_classes: {} })
      .where(eq(tenants.id, dbPrincipal().tenant_id));
  });

  async function conversation(tenant_id: string) {
    const [row] = await testDb.db
      .insert(conversations)
      .values({ tenant_id, status: "active" })
      .returning({ id: conversations.id });
    if (!row) throw new Error("conversation was not created");
    return row.id;
  }

  const CHANNELS = [
    { name: "Cockpit chat", surface: "chat", via: "chat", record_surface: "web" },
    {
      name: "Slack, Telegram and Google Chat",
      surface: "chat",
      via: "chat",
      record_surface: "chat",
    },
    { name: "Terminal", surface: "chat", via: "chat", record_surface: "sk_interactive" },
    { name: "MCP authoring conversation", surface: "mcp", via: "mcp", record_surface: "mcp" },
  ] as const;

  for (const channel of CHANNELS) {
    test(`${channel.name}: the workspace kind decides, the same as for MCP clients`, async () => {
      const principal = await person(`${channel.record_surface}-${channel.name.length}@test.local`);
      const conversation_id = await conversation(principal.tenant_id);
      const gate = (tool: string) =>
        runConfirmGate({
          tool,
          category: "tenant_write",
          surface: channel.surface,
          args: ARGS,
          db: testDb.db,
          tenant_id: principal.tenant_id,
          principal,
          approval_tool: tool,
          via: channel.via,
          record_surface: channel.record_surface,
          conversation_id,
          actor_id: principal.id,
          execution_mode: null,
          precheck: null,
          pause_blocked: false,
          confirmation_kind: null,
        });
      expect((await gate("authenticate_oauth")).kind).toBe("proceed");
      expect((await gate("rerun_execution")).kind).toBe("needs_confirm");
      await setModes({ ...PROFILE_MODES.standard, runs: "allow" }, principal.id);
      expect((await gate("rerun_execution")).kind).toBe("proceed");
      expect((await gate("delete_workflow")).kind).toBe("needs_confirm");
      await setModes({ ...PROFILE_MODES.standard, delete_revoke: "allow" }, principal.id);
      for (const [tool, kind] of Object.entries(APPROVAL_CLASS_OF_TOOL))
        if (kind === "delete_revoke")
          expect({ tool, kind: (await gate(tool)).kind }).toEqual({ tool, kind: "proceed" });
      await setModes(PROFILE_MODES.careful, principal.id);
      expect((await gate("authenticate_oauth")).kind).toBe("needs_confirm");
    });
  }

  test("only a person's own choice is named as the reason; an inherited default is not", async () => {
    const principal = await person("reason-owner@test.local");
    const owner = { tenant_id: principal.tenant_id, user_id: principal.id };
    const gate = () =>
      runConfirmGate({
        tool: "run_task",
        category: "tenant_write",
        surface: "chat",
        args: { task: "Follow-up" },
        ask_before_writing: true,
        db: testDb.db,
        tenant_id: principal.tenant_id,
        principal,
        approval_tool: "run_task",
        via: "chat",
        record_surface: "web",
        conversation_id: null,
        actor_id: principal.id,
        execution_mode: null,
        precheck: null,
        pause_blocked: false,
        confirmation_kind: null,
      });
    const inherited = await gate();
    expect(inherited.kind).toBe("needs_confirm");
    if (inherited.kind === "needs_confirm") expect(inherited.rule).not.toBe("ask_before_writing");
    await writeSetupPreferences(testDb.db, owner, { ask_before_writing: true });
    const chosen = await gate();
    expect(chosen.kind).toBe("needs_confirm");
    if (chosen.kind === "needs_confirm") expect(chosen.rule).toBe("ask_before_writing");
    await writeSetupPreferences(testDb.db, owner, { ask_before_writing: null });
  });

  test("an unattended task run follows the workspace kinds too", async () => {
    const principal = await person("task-run@test.local");
    await setModes(PROFILE_MODES.quick, principal.id);
    const result = await runConfirmGate({
      tool: "save_task",
      category: "tenant_write",
      surface: "chat",
      args: { name: "Follow-up" },
      task_run: true,
      db: testDb.db,
      tenant_id: principal.tenant_id,
      principal,
      approval_tool: "save_task",
      via: "chat",
      record_surface: "web",
      conversation_id: null,
      actor_id: principal.id,
      execution_mode: null,
      precheck: null,
      pause_blocked: false,
      confirmation_kind: null,
    });
    expect(result.kind).toBe("proceed");
  });
});
