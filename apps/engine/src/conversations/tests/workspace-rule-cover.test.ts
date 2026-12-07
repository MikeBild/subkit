import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { closeDb, type Db } from "../../db/client.ts";
import {
  auditLog,
  conversations,
  type ExternalApprovalRule,
  externalApprovalPolicies,
  tenants,
  toolApprovals,
  userSetupPreferences,
  users,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { EngineClient } from "../../engine-client/index.ts";
import { approvalRuleId } from "../../identity/index.ts";
import { resetMockProvider } from "../../llm/mock-provider.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createMockServer, jsonResponse, type MockServer } from "../../test-helpers/mock-http.ts";
import type { ToolContext } from "../tools/index.ts";
import { buildSyntheticWorkflowTools } from "../tools/sdk-wrap/synthetic-workflow-tools.ts";
import type { TurnEvent } from "../types.ts";
import { freshSignals } from "./turn-signals.ts";

let tdb: TestDb;
let db: Db;
let tenantId: string;
let userId: string;
let principal: ResolvedPrincipal;
let remote: MockServer;
let remoteWrites = 0;
let seq = 0;
const originalDatabaseUrl = testEnv.DATABASE_URL;

function toolCtx(conversation_id: string, askFirst: boolean): ToolContext {
  return {
    db,
    tenant_id: tenantId,
    conversation_id,
    actor_id: userId,
    principal,
    ask_before_writing: askFirst,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({
      tenant_id: tenantId,
      actor_id: userId,
      actor_type: "user",
      db,
    }),
    getDraft: () => ({ workflow: { name: "", steps: [] } }),
    setDraft: async () => {},
    surface: "web",
  };
}

async function newConversation(): Promise<string> {
  const [row] = await tdb.db
    .insert(conversations)
    .values({ tenant_id: tenantId, status: "active" })
    .returning({ id: conversations.id });
  if (!row) throw new Error("conversation seed failed");
  return row.id;
}

async function seedWriteWorkflow(): Promise<{ id: string; slug: string }> {
  seq += 1;
  const slug = `rule-delivery-${seq}`;
  const [wf] = await tdb.db
    .insert(workflows)
    .values({ tenant_id: tenantId, slug, name: slug, lifecycle: "active", is_tool: true })
    .returning();
  if (!wf) throw new Error("workflow seed failed");
  const [version] = await tdb.db
    .insert(workflowVersions)
    .values({
      tenant_id: tenantId,
      workflow_id: wf.id,
      version: 1,
      dag: {
        name: slug,
        slug,
        steps: [
          { id: "send", kind: "request", method: "POST", url: `${remote.baseUrl}/send`, body: {} },
        ],
      },
    })
    .returning();
  if (!version) throw new Error("version seed failed");
  await tdb.db
    .update(workflows)
    .set({ current_version_id: version.id })
    .where(eq(workflows.id, wf.id));
  return { id: wf.id, slug };
}

function sendRule(mode: "allow" | "ask"): ExternalApprovalRule {
  return { area: "http", connector_id: null, operation: `POST ${remote.baseUrl}/send`, mode };
}

async function setRules(rules: ExternalApprovalRule[]): Promise<void> {
  await tdb.db.delete(externalApprovalPolicies);
  await tdb.db
    .insert(externalApprovalPolicies)
    .values({ tenant_id: tenantId, revision: 1, rules, adopted: [] });
}

async function ruleUses() {
  return tdb.db
    .select()
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, tenantId),
        eq(auditLog.action, AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED),
      ),
    );
}

async function approvalsFor(tool: string) {
  return tdb.db
    .select()
    .from(toolApprovals)
    .where(and(eq(toolApprovals.tenant_id, tenantId), eq(toolApprovals.tool, tool)));
}

async function runSynthetic(slug: string, askFirst = true) {
  const events: TurnEvent[] = [];
  const tools = await buildSyntheticWorkflowTools({
    db,
    principal,
    ctx: toolCtx(await newConversation(), askFirst),
    signals: freshSignals(),
    events,
    toolPolicies: {},
  });
  const tool = tools[`wf_${slug}`];
  if (!tool?.execute) throw new Error("wf_ tool missing");
  return tool.execute({}, { toolCallId: `rule-${slug}`, messages: [], context: {} });
}

beforeAll(async () => {
  tdb = await createTestDb("workspace-rule-cover");
  db = tdb.db as unknown as Db;
  await closeDb();
  testEnv.DATABASE_URL = tdb.url;
  resetMockProvider();
  remote = await createMockServer((req, res) => {
    if (req.method === "POST") remoteWrites += 1;
    return jsonResponse(res, 200, { ok: true });
  });
  const [tenant] = await tdb.db
    .insert(tenants)
    .values({ slug: "t-workspace-rule-cover", display_name: "Workspace Rule Cover" })
    .returning();
  if (!tenant) throw new Error("tenant seed failed");
  tenantId = tenant.id;
  const [person] = await tdb.db
    .insert(users)
    .values({
      tenant_id: tenantId,
      email: "owner@workspace-rule-cover.test.local",
      role_id: await builtinRoleId(tdb.db, "admin"),
    })
    .returning();
  if (!person) throw new Error("user seed failed");
  userId = person.id;
  principal = { provider: "test", kind: "user", id: userId, tenant_id: tenantId, roles: ["admin"] };
}, 30_000);

beforeEach(async () => {
  await tdb.db.delete(userSetupPreferences);
  await tdb.db.delete(auditLog);
});

afterAll(async () => {
  await remote.close();
  await closeDb();
  if (originalDatabaseUrl === undefined) delete testEnv.DATABASE_URL;
  else testEnv.DATABASE_URL = originalDatabaseUrl;
  await tdb.cleanup();
}, 30_000);

describe("workspace approval rules take effect on workflow runs from chat", () => {
  test("a wf_<slug> run whose only write an allow rule covers runs without a card and records the rule", async () => {
    await setRules([sendRule("allow")]);
    const { slug } = await seedWriteWorkflow();
    const before = remoteWrites;
    const result = (await runSynthetic(slug)) as { ok: boolean; data?: Record<string, unknown> };
    expect(remoteWrites).toBe(before + 1);
    expect(result).not.toHaveProperty("pause");
    expect(result).toMatchObject({
      ok: true,
      data: { approval_kind: "rule", status: "succeeded" },
    });
    const approvals = await approvalsFor(`wf_${slug}`);
    expect(approvals).toHaveLength(1);
    expect(approvals[0]?.granted_by_user_id).toBe(userId);
    expect(approvals[0]?.consumed_at).not.toBeNull();
    const uses = await ruleUses();
    expect(uses).toHaveLength(1);
    expect(uses[0]?.metadata).toMatchObject({
      approval_kind: "rule",
      rule_ids: [approvalRuleId(sendRule("allow"))],
      revision: 1,
      tool: `wf_${slug}`,
    });
  });

  test("without the ask-first default a covered write also runs without a card", async () => {
    await setRules([sendRule("allow")]);
    const { slug } = await seedWriteWorkflow();
    const before = remoteWrites;
    const result = await runSynthetic(slug, false);
    expect(result).not.toHaveProperty("pause");
    expect(remoteWrites).toBe(before + 1);
    expect(await ruleUses()).toHaveLength(1);
  });

  test("without a rule the held-writes card stays", async () => {
    await setRules([]);
    const { slug } = await seedWriteWorkflow();
    const before = remoteWrites;
    const result = await runSynthetic(slug);
    expect(result).toMatchObject({ ok: false, pause: { tool_name: "ask_user_confirm" } });
    expect(remoteWrites).toBe(before);
  });

  test("an ask rule keeps the held-writes card", async () => {
    await setRules([sendRule("ask")]);
    const { slug } = await seedWriteWorkflow();
    const before = remoteWrites;
    const result = await runSynthetic(slug);
    expect(result).toMatchObject({ ok: false, pause: { tool_name: "ask_user_confirm" } });
    expect(remoteWrites).toBe(before);
    expect(await ruleUses()).toHaveLength(0);
  });

  test("the person's own explicit ask-first choice still wins over an allow rule", async () => {
    await setRules([sendRule("allow")]);
    await tdb.db
      .insert(userSetupPreferences)
      .values({ tenant_id: tenantId, user_id: userId, ask_before_writing: true });
    const { slug } = await seedWriteWorkflow();
    const before = remoteWrites;
    const result = await runSynthetic(slug);
    expect(result).toMatchObject({ ok: false, pause: { tool_name: "ask_user_confirm" } });
    expect(remoteWrites).toBe(before);
  });
});
