import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog } from "../../db/schema/index.ts";
import { seedConnector, seedWorkflow } from "../../test-helpers/seed.ts";
import { requestApproval } from "../../tools/index.ts";
import {
  browserCookie,
  nextApprovalId,
  requester,
  SECRET_ARG_VALUE,
  server,
  setupToolApprovals,
} from "../tests/tool-approvals-fixtures.ts";
import { approvalCopy } from "./tool-approval-copy.ts";
import { APPROVAL_CLASSES_HREF, WORKSPACE_APPROVALS_HREF } from "./tool-approval-ui.ts";

setupToolApprovals();

async function open(url: string, locale: "de" | "en"): Promise<string> {
  const res = await fetch(url, {
    headers: { cookie: browserCookie, "accept-language": locale },
    signal: AbortSignal.timeout(5_000),
  });
  expect(res.status).toBe(200);
  return await res.text();
}

describe("approval decide page action summary", () => {
  for (const locale of ["de", "en"] as const) {
    test(`${locale}: an MCP connector delete shows tool, connector, environment and the setting that controls it`, async () => {
      const copy = approvalCopy(locale);
      const connector = await seedConnector(server.db, {
        tenant_id: server.tenantId,
        slug: `github-qa-dispatch-${locale}`,
        display_name: "GitHub QA Dispatch",
        environment: "prod",
      });
      const approval_id = nextApprovalId();
      const { approval_url } = await requestApproval({
        db: server.db,
        principal: requester,
        approval_id,
        tool: "delete_connector",
        surface: "mcp",
        via: "mcp",
        reason: "write_gate",
        execution_mode: null,
        args: { id: connector.id },
        approval_class: "delete_revoke",
      });
      const html = await open(approval_url ?? "", locale);
      expect(html).toContain("delete_connector");
      expect(html).toContain(`GitHub QA Dispatch (github-qa-dispatch-${locale})`);
      expect(html).toContain(copy.prod);
      expect(html).toContain(
        copy.reasonClassAsk.replace("{kind}", copy.approvalClasses.delete_revoke),
      );
      expect(html).not.toContain(copy.unknownEffect);
      expect(html).not.toContain(`<dd>${copy.unspecified}</dd>`);
    });
  }

  test("an external MCP tool names its connector and environment and points to request approvals", async () => {
    const copy = approvalCopy("en");
    await seedConnector(server.db, {
      tenant_id: server.tenantId,
      slug: "finanz-mail",
      display_name: "Finanz Mail",
      driver: "mcp",
      environment: "prod",
    });
    const approval_id = nextApprovalId();
    const { approval_url } = await requestApproval({
      db: server.db,
      principal: requester,
      approval_id,
      tool: "mcp_finanz-mail__send_mail",
      surface: "chat",
      via: "chat",
      reason: "write_gate",
      execution_mode: null,
      args: { to: "someone@example.test", text: SECRET_ARG_VALUE },
    });
    const html = await open(approval_url ?? "", "en");
    expect(html).toContain("Finanz Mail (finanz-mail)");
    expect(html).toContain(copy.prod);
    expect(html).toContain(copy.reasonExternalDefault);
    expect(html).not.toContain(copy.approvalClasses.delete_revoke);
    expect(html).not.toContain(SECRET_ARG_VALUE);
    expect(html).not.toContain("someone@example.test");
  });

  test("a workflow change names the workflow, reads workspace-wide and hides sensitive inputs", async () => {
    const copy = approvalCopy("en");
    const { workflow } = await seedWorkflow(server.db, {
      tenant_id: server.tenantId,
      slug: "morning-digest",
      name: "Morning digest",
    });
    const approval_id = nextApprovalId();
    const { approval_url } = await requestApproval({
      db: server.db,
      principal: requester,
      approval_id,
      tool: "restore_workflow_version",
      surface: "mcp",
      via: "mcp",
      reason: "write_gate",
      execution_mode: null,
      args: { workflow_id: workflow.id, version: 3, api_token: SECRET_ARG_VALUE },
    });
    const html = await open(approval_url ?? "", "en");
    expect(html).toContain("Morning digest (morning-digest)");
    expect(html).toContain(copy.workspaceWide);
    expect(html).toContain(copy.inputsOmitted.replace("{count}", "1"));
    expect(html).not.toContain(SECRET_ARG_VALUE);
    expect(html).toContain(
      copy.reasonClassFixed.replace("{kind}", copy.approvalClasses.credentials),
    );
    expect(html).not.toContain(`href="${WORKSPACE_APPROVALS_HREF}"`);
  });

  test("a switchable kind names itself on the page and links the approval settings", async () => {
    const copy = approvalCopy("de");
    const approval_id = nextApprovalId();
    const { approval_url } = await requestApproval({
      db: server.db,
      principal: requester,
      approval_id,
      tool: "authenticate_oauth",
      surface: "mcp",
      via: "mcp",
      reason: "write_gate",
      execution_mode: null,
      args: { connector_id: "00000000-0000-4000-8000-0000000000aa" },
    });
    const html = await open(approval_url ?? "", "de");
    expect(html).toContain(copy.reasonClassAsk.replace("{kind}", copy.approvalClasses.sign_in));
    expect(html).toContain(`href="${APPROVAL_CLASSES_HREF}"`);
  });

  test("the audit view tells which tool asked and why", async () => {
    const approval_id = nextApprovalId();
    await requestApproval({
      db: server.db,
      principal: requester,
      approval_id,
      tool: "save_task",
      surface: "mcp",
      via: "mcp",
      reason: "write_gate",
      execution_mode: null,
      args: { name: "Daily digest" },
    });
    const [row] = await server.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, server.tenantId),
          eq(auditLog.resource_id, approval_id),
          eq(auditLog.action, "approval.requested"),
        ),
      );
    expect(row?.metadata).toMatchObject({
      tool: "save_task",
      resolver_reason: "write_gate",
      approval_class: "subkit_changes",
    });
  });
});
