import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, desc, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/index.ts";
import { issueBrowserSession } from "../../auth/browser-session.ts";
import { setConfigKey } from "../../config/loader.ts";
import { auditLog } from "../../db/schema/audit.ts";
import { connectors, users } from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let apiKey = "";
let connectorId = "";

beforeAll(async () => {
  suite = await startMcpTestSuite("approval-rules-approve");
  await setConfigKey("server.public_base_url", suite.http.baseUrl, { force: true });
  apiKey = (await suite.issueApiKey(["*", "mcp:admin"])).plaintext;
  connectorId = (
    await suite.seedConnector({
      slug: "notes",
      display_name: "Notes",
      driver: "http",
      base_url: "https://notes.example.test/api",
    })
  ).id;
});

afterAll(async () => {
  await suite.cleanup();
});

const bearer = { authorization: `Bearer ${apiKey}`, "content-type": "application/json" };

async function propose(path: string, body: unknown) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, {
    method: "PUT",
    headers: { ...bearer, authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(409);
  const answer = (await res.json()) as { details: { approval_id: string; approval_url: string } };
  return answer.details;
}

async function read(path: string) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  return (await res.json()) as Record<string, unknown>;
}

async function browser(userId: string, approvalUrl: string) {
  const login = await issueBrowserSession({
    db: suite.http.db,
    tenantId: suite.http.tenantId,
    userId,
    redirectTo: approvalUrl,
    via: "approval_rules_proposal_test",
  });
  return { cookie: login.headers.get("set-cookie") ?? "" };
}

async function page(userId: string, approvalUrl: string) {
  const headers = await browser(userId, approvalUrl);
  const res = await fetch(approvalUrl, { headers });
  return { headers, html: await res.text() };
}

async function decide(
  approvalUrl: string,
  decision: "approve" | "decline",
  userId = suite.http.userId,
) {
  const { headers, html } = await page(userId, approvalUrl);
  const csrf = /name="csrf_token" value="([^"]+)"/.exec(html)?.[1] ?? "";
  const grant = new URL(approvalUrl).searchParams.get("grant") ?? "";
  const res = await fetch(`${suite.http.baseUrl}/v1/tool-approvals/decide`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant, decision, csrf_token: csrf }).toString(),
  });
  return { status: res.status, html: await res.text() };
}

const rules = (revision: number, mode: "ask" | "allow") => ({
  expected_tenant_id: suite.http.tenantId,
  revision,
  rules: [{ area: "http", connector_id: connectorId, operation: null, mode }],
  adopt: [],
});

async function latestAudit(action: string) {
  const [row] = await suite.http.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, suite.http.tenantId), eq(auditLog.action, action)))
    .orderBy(desc(auditLog.ts))
    .limit(1);
  return row;
}

test("AC-4: the approval page shows old mode → new mode, who proposed it and from where", async () => {
  const proposal = await propose("/v1/workspace/approval-rules", rules(0, "allow"));
  const { html } = await page(suite.http.userId, proposal.approval_url);
  expect(html).toContain("Change the workspace approval rules?");
  expect(html).toMatch(
    /<span>Notes<\/span>: <span class="mono">default<\/span> → <span class="mono strong">allow without asking/,
  );
  expect(html).toContain("Proposed by");
  expect(html).toContain("Programming interface (API)");
  expect(html).not.toContain("cannot show in advance what this action reaches");
  const declined = await decide(proposal.approval_url, "decline");
  expect(declined.status).toBe(200);
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({ revision: 0, rules: [] });
});

test("AC-4: a member cannot approve a proposal; nothing is applied", async () => {
  const [member] = await suite.http.db
    .insert(users)
    .values({
      tenant_id: suite.http.tenantId,
      email: "member@approval-approve.test",
      display_name: "Member",
      role_id: await builtinRoleId(suite.http.db, "member"),
    })
    .returning({ id: users.id });
  if (!member) throw new Error("member fixture missing");
  const proposal = await propose("/v1/workspace/approval-rules", rules(0, "allow"));
  const refused = await decide(proposal.approval_url, "approve", member.id);
  expect(refused.status).toBe(403);
  expect(refused.html).toContain("Only an administrator can approve this");
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({ revision: 0, rules: [] });
});

test("AC-4/AC-5: approving applies the change like the Cockpit and audits the proposal", async () => {
  const proposal = await propose("/v1/workspace/approval-rules", {
    ...rules(0, "allow"),
    adopt: [connectorId],
  });
  const approved = await decide(proposal.approval_url, "approve");
  expect(approved.status).toBe(200);
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({
    revision: 1,
    rules: [{ area: "http", connector_id: connectorId, operation: null, mode: "allow" }],
  });
  const entry = await latestAudit(AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED);
  expect(entry).toMatchObject({
    actor_id: suite.http.userId,
    actor_type: "user",
    result: "success",
    before: { revision: 0, rules: [] },
    after: { revision: 1, rules: [{ connector_id: connectorId, mode: "allow" }] },
    metadata: {
      proposal_id: proposal.approval_id,
      proposed_by: suite.http.userId,
      proposed_via: "http",
    },
  });
  const effective = await read(
    `/v1/workspace/approval-rules/effective?connector_id=${connectorId}&operation=${encodeURIComponent("POST /notes")}`,
  );
  expect(effective).toMatchObject({
    operational: { decided_by: "rule", mode: "allow", level: "connector" },
  });
});

test("AC-6 and edge: of two proposals against one revision the second answers 409 and changes nothing", async () => {
  const first = await propose("/v1/workspace/approval-rules", rules(1, "ask"));
  const second = await propose("/v1/workspace/approval-rules", {
    ...rules(1, "allow"),
    rules: [],
  });
  expect((await decide(first.approval_url, "approve")).status).toBe(200);
  const stale = await decide(second.approval_url, "approve");
  expect(stale.status).toBe(409);
  expect(stale.html).toContain("The rules changed in the meantime");
  expect(stale.html).toContain('data-testid="decision-action"');
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({
    revision: 2,
    rules: [{ mode: "ask" }],
  });
});

test("edge: a connector deleted before approval answers 422", async () => {
  const proposal = await propose("/v1/workspace/approval-rules", rules(2, "allow"));
  await suite.http.db
    .update(connectors)
    .set({ deleted_at: new Date(getTestNow()) })
    .where(eq(connectors.id, connectorId));
  const refused = await decide(proposal.approval_url, "approve");
  expect(refused.status).toBe(422);
  expect(refused.html).toContain("This change can no longer be applied");
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({ revision: 2 });
});

test("AC-5: an approved classes proposal writes the classes audit entry with the proposal", async () => {
  const proposal = await propose("/v1/workspace/approval-classes", {
    classes: {
      ...((await read("/v1/workspace/approval-classes")).classes as object),
      runs: "allow",
    },
  });
  expect((await decide(proposal.approval_url, "approve")).status).toBe(200);
  expect(await read("/v1/workspace/approval-classes")).toMatchObject({
    classes: { runs: "allow" },
  });
  const entry = await latestAudit(AuditAction.WORKSPACE_APPROVAL_CLASSES_CHANGED);
  expect(entry).toMatchObject({
    actor_id: suite.http.userId,
    after: { approval_classes: { runs: "allow" } },
    metadata: { proposal_id: proposal.approval_id, proposed_via: "http" },
  });
});

test("AC-5: a proposal from MCP applies the same way and names MCP as its surface", async () => {
  const current = (await read("/v1/workspace/approval-rules")) as { revision: number };
  const client = await suite.connectWithApiKey(apiKey);
  let details: { approval_id: string; approval_url: string };
  try {
    const result = await client.callTool({
      name: "subkit_propose_approval_change",
      arguments: {
        rules: {
          revision: current.revision,
          rules: [
            {
              class: "egress",
              area: "workspace",
              connector_id: null,
              operation: null,
              mode: "allow",
            },
          ],
        },
      },
    });
    const content = result.content as Array<{ type: string; text: string }>;
    details = JSON.parse(content[0]?.text ?? "{}").details;
  } finally {
    await client.close();
  }
  expect((await decide(details.approval_url, "approve")).status).toBe(200);
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({
    revision: current.revision + 1,
    rules: [{ class: "egress", area: "workspace", mode: "allow" }],
  });
  const entry = await latestAudit(AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED);
  expect(entry?.metadata).toMatchObject({ proposal_id: details.approval_id, proposed_via: "mcp" });
});

test("AC-5: after approval the next connector call is decided by the new rule", async () => {
  let requests = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return Response.json({ ok: true, entry: "entry-proj-8" });
    },
  });
  const client = await suite.connect();
  try {
    const ledger = await suite.seedConnector({
      slug: "ledger",
      display_name: "Ledger",
      driver: "http",
      base_url: upstream.url.origin,
      environment: "prod",
    });
    const call = async () => {
      const result = await client.callTool({
        name: "call_connector",
        arguments: { connector_id: ledger.id, method: "POST", path: "/entries", body: {} },
      });
      const content = result.content as Array<{ type: string; text?: string }>;
      return JSON.parse(content[0]?.text ?? "{}") as { status?: string | number };
    };
    expect(await call()).toMatchObject({ status: "needs_confirm" });
    expect(requests).toBe(0);

    const current = (await read("/v1/workspace/approval-rules")) as {
      revision: number;
      rules: unknown[];
    };
    const proposal = await propose("/v1/workspace/approval-rules", {
      expected_tenant_id: suite.http.tenantId,
      revision: current.revision,
      rules: [
        ...current.rules,
        { area: "http", connector_id: ledger.id, operation: null, mode: "allow" },
      ],
      adopt: [],
    });
    expect(await call()).toMatchObject({ status: "needs_confirm" });
    expect(requests).toBe(0);

    expect((await decide(proposal.approval_url, "approve")).status).toBe(200);
    const after = await call();
    expect(after.status).not.toBe("needs_confirm");
    expect(after).toMatchObject({ status: 200, metadata: { connector_id: ledger.id } });
    expect(requests).toBe(1);
  } finally {
    await client.close();
    upstream.stop(true);
  }
});
