import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PROFILE_MODES } from "@shared/approval-classes.ts";
import { and, eq } from "drizzle-orm";
import { auditLog } from "../../db/schema/audit.ts";
import { tenants } from "../../db/schema/index.ts";
import { changeApprovalClasses } from "../../identity/persistence/approval-classes.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let key = "";

beforeAll(async () => {
  suite = await startMcpTestSuite("approval-classes");
  key = (await suite.issueApiKey(["*", "mcp:admin"])).plaintext;
});

afterAll(async () => {
  await suite.cleanup();
});

beforeEach(async () => {
  await suite.http.db
    .update(tenants)
    .set({ approval_classes: {} })
    .where(eq(tenants.id, suite.http.tenantId));
  await setup({ ask_before_writing: null });
});

function body(result: Record<string, unknown>) {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0]?.text ?? "{}") as Record<string, unknown>;
}

async function call(name: string, args: Record<string, unknown>) {
  const client = await suite.connectWithApiKey(key);
  try {
    return body(await client.callTool({ name, arguments: args }));
  } finally {
    await client.close();
  }
}

async function profile(name: keyof typeof PROFILE_MODES) {
  await changeApprovalClasses(suite.http.db, {
    tenant_id: suite.http.tenantId,
    next: PROFILE_MODES[name],
    actor_id: suite.http.userId,
  });
}

async function setup(change: { ask_before_writing: boolean | null }) {
  const res = await fetch(`${suite.http.baseUrl}/v1/identity/me/setup`, {
    method: "PUT",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(change),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { ask_before_writing: boolean; ask_before_writing_chosen: boolean };
}

async function branding() {
  const res = await fetch(`${suite.http.baseUrl}/v1/tenant/branding`, {
    headers: { authorization: `Bearer ${key}` },
  });
  return ((await res.json()) as { revision: number }).revision;
}

const brandingChange = (revision: number) => ({
  revision,
  display_name: `Workspace ${revision}`,
  subtitle: "Set over MCP",
  palette: "indigo",
  logos: { light: { operation: "keep" }, dark: { operation: "keep" } },
  app_icon: { operation: "keep" },
});

const UNKNOWN = "33333333-3333-4333-8333-333333333333";

async function skipped(tool: string) {
  const rows = await suite.http.db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, suite.http.tenantId),
        eq(auditLog.action, "approval.skipped_by_policy"),
      ),
    );
  return rows
    .map((row) => row.metadata as Record<string, unknown>)
    .filter((metadata) => metadata.tool === tool);
}

describe("approval settings over a real MCP connection", () => {
  test("standard: a change in SubKit asks and names its kind and setting; sign-in does not ask", async () => {
    const pending = await call("update_tenant_branding", brandingChange(await branding()));
    expect(pending).toMatchObject({ status: "needs_confirm", tool: "update_tenant_branding" });
    expect(pending.reason).toEqual({
      class: "approval_class",
      rule_id: "approvals.classes.subkit_changes",
      scope: "workspace",
      change_url: "/cockpit/settings?area=rules#approval-classes",
    });

    const signIn = await call("authenticate_oauth", { connector_id: UNKNOWN });
    expect(signIn.status).not.toBe("needs_confirm");
    expect(signIn.error_code).toBe("connector_missing");
  });

  test("careful: signing in asks too", async () => {
    await profile("careful");
    const signIn = await call("authenticate_oauth", { connector_id: UNKNOWN });
    expect(signIn).toMatchObject({ status: "needs_confirm", tool: "authenticate_oauth" });
  });

  test("quick: a change runs without a link and is audited; deleting still asks", async () => {
    await profile("quick");
    const before = await branding();
    const saved = await call("update_tenant_branding", brandingChange(before));
    expect(saved.status).not.toBe("needs_confirm");
    expect(await branding()).toBe(before + 1);
    expect(await skipped("update_tenant_branding")).toContainEqual(
      expect.objectContaining({ policy: "approvals.classes", reason: "subkit_changes" }),
    );

    const removal = await call("delete_schedule", { id: UNKNOWN });
    expect(removal).toMatchObject({ status: "needs_confirm", tool: "delete_schedule" });
    expect(removal.reason).toMatchObject({
      rule_id: "approvals.classes.delete_revoke",
      change_url: "/cockpit/settings?area=rules#approval-classes",
    });
  });

  test("deleting allowed: the tool runs without a link and is audited", async () => {
    await changeApprovalClasses(suite.http.db, {
      tenant_id: suite.http.tenantId,
      next: { ...PROFILE_MODES.quick, delete_revoke: "allow" },
      actor_id: suite.http.userId,
    });
    const removal = await call("delete_schedule", { id: UNKNOWN });
    expect(removal.status).not.toBe("needs_confirm");
    expect(await skipped("delete_schedule")).toContainEqual(
      expect.objectContaining({ policy: "approvals.classes", reason: "delete_revoke" }),
    );
  });

  test("a person who chose to be asked is asked; following the workspace again lets it run", async () => {
    await profile("quick");
    expect(await setup({ ask_before_writing: true })).toMatchObject({
      ask_before_writing: true,
      ask_before_writing_chosen: true,
    });
    const asked = await call("update_tenant_branding", brandingChange(await branding()));
    expect(asked).toMatchObject({ status: "needs_confirm" });

    expect(await setup({ ask_before_writing: null })).toMatchObject({
      ask_before_writing_chosen: false,
    });
    const before = await branding();
    const ran = await call("update_tenant_branding", brandingChange(before));
    expect(ran.status).not.toBe("needs_confirm");
    expect(await branding()).toBe(before + 1);
  });

  test("an administrator's API key reads the workspace setting but cannot change it directly", async () => {
    const endpoint = `${suite.http.baseUrl}/v1/workspace/approval-classes`;
    const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
    const read = await fetch(endpoint, { headers });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ profile: "standard" });
    const change = await fetch(endpoint, {
      method: "PUT",
      headers,
      body: JSON.stringify({ profile: "quick" }),
    });
    expect(change.status).toBe(409);
    expect(await change.json()).toMatchObject({ code: "approval_required" });
    const after = await fetch(endpoint, { headers });
    expect(await after.json()).toMatchObject({ profile: "standard" });
  });
});
