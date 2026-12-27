import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, users } from "../../db/schema/index.ts";
import { sha256Hex } from "../../identity/api-key.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { browserSessionHeaders, createSecondaryTenant } from "../tests/setup.ts";
import {
  approvalRow,
  decide,
  grantParam,
  seedApproval,
  server,
  setupToolApprovals,
} from "../tests/tool-approvals-fixtures.ts";

setupToolApprovals();

const nextUuid = createDeterministicUuidFactory(0x9a7e1);

const apiKeyHeaders = () => ({
  authorization: `Bearer ${server.apiKey}`,
  "content-type": "application/json",
});

async function propose(): Promise<{ approval_id: string; approval_url: string }> {
  const current = (await (
    await fetch(`${server.baseUrl}/v1/workspace/approval-rules`, { headers: apiKeyHeaders() })
  ).json()) as { revision: number; rules: Record<string, unknown>[] };
  const mode = current.rules.some((r) => r.class === "egress" && r.mode === "ask")
    ? "allow"
    : "ask";
  const proposed = await fetch(`${server.baseUrl}/v1/workspace/approval-rules`, {
    method: "PUT",
    headers: apiKeyHeaders(),
    body: JSON.stringify({
      expected_tenant_id: server.tenantId,
      revision: current.revision,
      adopt: [],
      rules: [{ class: "egress", area: "workspace", connector_id: null, operation: null, mode }],
    }),
  });
  expect(proposed.status).toBe(409);
  const { details } = (await proposed.json()) as {
    details: { approval_id: string; approval_url: string };
  };
  expect(details.approval_url).toContain("/v1/tool-approvals/decide?grant=");
  return details;
}

const openLink = (approval_id: string, headers: Record<string, string>) =>
  fetch(`${server.baseUrl}/v1/workspace/approval-rules/proposals/${approval_id}/link`, {
    method: "POST",
    headers,
  });

async function memberHeaders(): Promise<Record<string, string>> {
  const [member] = await server.db
    .insert(users)
    .values({
      tenant_id: server.tenantId,
      email: `member-${nextUuid()}@proposal-link.test.local`,
      role_id: await builtinRoleId(server.db, "member"),
    })
    .returning();
  if (!member) throw new Error("member fixture failed");
  return browserSessionHeaders(server, member.id);
}

describe("POST /v1/workspace/approval-rules/proposals/{id}/link", () => {
  test("AC-7: Open mints a fresh single-use link, the proposer's link stops working and opening approves nothing", async () => {
    const proposal = await propose();
    const admin = await browserSessionHeaders(server, server.userId);

    const opened = await openLink(proposal.approval_id, admin);
    expect(opened.status).toBe(200);
    const link = (await opened.json()) as { approval_id: string; approval_url: string };
    expect(link.approval_id).toBe(proposal.approval_id);
    const fresh = grantParam(link.approval_url);
    expect(fresh).not.toBe(grantParam(proposal.approval_url));

    const row = await approvalRow(proposal.approval_id);
    expect(row?.portal_token_sha256).toBe(sha256Hex(fresh));
    expect(JSON.stringify(row)).not.toContain(fresh);

    const page = await fetch(link.approval_url, { headers: { cookie: admin.cookie ?? "" } });
    expect(page.status).toBe(200);
    expect((await approvalRow(proposal.approval_id))?.granted_at).toBeNull();

    const proposerPage = await fetch(proposal.approval_url, {
      headers: { cookie: admin.cookie ?? "" },
    });
    expect(proposerPage.status).toBe(400);
    expect((await decide(grantParam(proposal.approval_url), "decline")).status).toBe(400);
    expect((await approvalRow(proposal.approval_id))?.declined_at).toBeNull();

    expect((await decide(fresh, "decline")).status).toBe(200);
    expect((await approvalRow(proposal.approval_id))?.declined_at).not.toBeNull();
    expect((await decide(fresh, "decline")).status).toBe(400);

    const audited = await server.db
      .select({ actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "approval.link_reissued"),
          eq(auditLog.resource_id, proposal.approval_id),
        ),
      );
    expect(audited).toEqual([{ actor_id: server.userId }]);
  });

  test("AC-7: only an administrator browser session of the same workspace gets a link", async () => {
    const proposal = await propose();
    const before = (await approvalRow(proposal.approval_id))?.portal_token_sha256;

    expect((await openLink(proposal.approval_id, apiKeyHeaders())).status).toBe(403);
    expect((await openLink(proposal.approval_id, await memberHeaders())).status).toBe(403);
    const other = await createSecondaryTenant(server, "proposal-link");
    const foreign = await openLink(proposal.approval_id, await other.admin.sessionHeaders());
    expect(foreign.status).toBe(409);
    expect(await foreign.json()).toMatchObject({ code: "proposal_not_open" });

    expect((await approvalRow(proposal.approval_id))?.portal_token_sha256).toBe(before);
    expect(
      (
        await fetch(proposal.approval_url, {
          headers: await browserSessionHeaders(server, server.userId),
        })
      ).status,
    ).toBe(200);
  });

  test("AC-7: a decided proposal or an approval that is no proposal gets no link", async () => {
    const admin = await browserSessionHeaders(server, server.userId);
    const decided = await propose();
    expect((await decide(grantParam(decided.approval_url), "decline")).status).toBe(200);
    const closed = await openLink(decided.approval_id, admin);
    expect(closed.status).toBe(409);
    expect(await closed.json()).toMatchObject({ code: "proposal_not_open" });

    const other = await seedApproval();
    const before = (await approvalRow(other.approval_id))?.portal_token_sha256;
    expect((await openLink(other.approval_id, admin)).status).toBe(409);
    expect((await approvalRow(other.approval_id))?.portal_token_sha256).toBe(before);

    expect((await openLink(nextUuid(), admin)).status).toBe(409);
  });
});
