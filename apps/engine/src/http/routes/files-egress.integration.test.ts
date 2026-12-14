import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { parseFileIdOrThrow } from "../../api/files-schemas.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { createConnector } from "../../connectors/service.ts";
import { auditLog, externalApprovalPolicies, fileLinks } from "../../db/schema/index.ts";
import { buildMcpStubCtx } from "../../mcp/adapter.ts";
import { declineApproval, grantApproval } from "../../tools/approval.ts";
import { dispatchTool } from "../../tools/dispatcher.ts";
import { conversationToolProvider } from "../../tools/providers/conversation.ts";
import { buildRegistry } from "../../tools/registry.ts";
import {
  browserSessionHeaders,
  createHttpTestServer,
  type HttpTestServer,
} from "../tests/setup.ts";

let srv: HttpTestServer;
let connectorId: string;

beforeAll(async () => {
  srv = await createHttpTestServer("files-egress");
  const connector = await createConnector(
    {
      tenant_id: srv.tenantId,
      input: {
        name: "Egress files",
        driver: "http",
        environment: "dev",
        base_url: "https://api.example.test",
        auth_type: "none",
        config: {},
      },
      actor_id: srv.userId,
    },
    srv.db,
  );
  connectorId = connector.id;
}, 60_000);

afterAll(async () => {
  await srv.cleanup();
}, 30_000);

const apiKeyHeaders = () => ({ authorization: `Bearer ${srv.apiKey}`, connection: "close" });

async function upload(name: string, text: string): Promise<string> {
  const res = await fetch(`${srv.baseUrl}/v1/files/inline`, {
    method: "POST",
    headers: { ...apiKeyHeaders(), "content-type": "application/json" },
    body: JSON.stringify({
      filename: name,
      content_type: "text/plain",
      content_base64: Buffer.from(text).toString("base64"),
    }),
  });
  expect([200, 201]).toContain(res.status);
  return ((await res.json()) as { id: string }).id;
}

async function setEgressRules(rules: { connector_id: string | null; mode: "ask" | "allow" }[]) {
  await srv.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, srv.tenantId));
  if (rules.length === 0) return;
  await srv.db.insert(externalApprovalPolicies).values({
    tenant_id: srv.tenantId,
    revision: 1,
    rules: rules.map((rule) => ({
      class: "egress" as const,
      area: rule.connector_id ? ("http" as const) : ("workspace" as const),
      connector_id: rule.connector_id,
      operation: null,
      mode: rule.mode,
    })),
  });
}

const content = (id: string, headers: Record<string, string> = apiKeyHeaders()) =>
  fetch(`${srv.baseUrl}/v1/files/${id}/content`, { headers });

type AskBody = {
  code: string;
  details: { needs_confirm: boolean; approval_id: string; approval_url: string | null };
};

function replayDeps() {
  const principal = {
    provider: "test",
    kind: "user",
    id: srv.userId,
    tenant_id: srv.tenantId,
    roles: ["admin"],
    auth_source: {
      kind: "mcp_oauth",
      access_token_id: "51111111-1111-4111-8111-111111111111",
      client_id: "client",
    },
  } as ResolvedPrincipal;
  return {
    registry: buildRegistry([conversationToolProvider]),
    db: srv.db,
    principal,
    mcpMode: "product" as const,
    buildMcpStubCtx: () => buildMcpStubCtx({ db: srv.db, principal }),
  };
}

describe("GET /v1/files/{id}/content follows Egress for external callers", () => {
  test("an API key asks by default, a Cockpit session downloads, and a granted approval replays once", async () => {
    await setEgressRules([]);
    const id = await upload("egress-default.txt", "EGRESS-DEFAULT-BODY");

    const asked = await content(id);
    expect(asked.status).toBe(409);
    const body = (await asked.json()) as AskBody;
    expect(body).toMatchObject({
      code: "approval_required",
      details: {
        needs_confirm: true,
        reason: {
          class: "egress",
          rule_id: "egress|workspace|*|*",
          scope: "workspace",
          change_url: "/cockpit/settings?area=rules&rule_id=egress%7Cworkspace%7C*%7C*",
        },
      },
    });
    expect(body.details.approval_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(body)).not.toContain("EGRESS-DEFAULT-BODY");

    const cockpit = await content(id, await browserSessionHeaders(srv, srv.userId));
    expect(cockpit.status).toBe(200);
    expect(await cockpit.text()).toBe("EGRESS-DEFAULT-BODY");

    const granted = await grantApproval({
      db: srv.db,
      tenant_id: srv.tenantId,
      approval_id: body.details.approval_id,
      granted_by_user_id: srv.userId,
      via: "portal",
    });
    expect(granted.ok).toBe(true);
    const deps = replayDeps();
    const replay = () =>
      dispatchTool(deps, {
        surface: "mcp",
        name: "read_file",
        args: {},
        meta: { sk_confirm: true, sk_confirm_id: body.details.approval_id },
      });
    const replayed = await replay();
    expect(replayed.status).toBe("ok");
    expect(JSON.stringify(replayed)).toContain("EGRESS-DEFAULT-BODY");
    expect((await replay()).status).toBe("error");
  });

  test("a declined approval cannot be replayed", async () => {
    await setEgressRules([]);
    const id = await upload("egress-declined.txt", "EGRESS-DECLINED-BODY");
    const body = (await (await content(id)).json()) as AskBody;
    const declined = await declineApproval({
      db: srv.db,
      tenant_id: srv.tenantId,
      approval_id: body.details.approval_id,
      granted_by_user_id: srv.userId,
      via: "portal",
    });
    expect(declined.ok).toBe(true);
    const replayed = await dispatchTool(replayDeps(), {
      surface: "mcp",
      name: "read_file",
      args: {},
      meta: { sk_confirm: true, sk_confirm_id: body.details.approval_id },
    });
    expect(replayed.status).toBe("error");
    expect(JSON.stringify(replayed)).not.toContain("EGRESS-DECLINED-BODY");
  });

  test("a workspace Allow downloads and audits the skipped question", async () => {
    await setEgressRules([{ connector_id: null, mode: "allow" }]);
    const id = await upload("egress-allowed.txt", "EGRESS-ALLOWED-BODY");
    const allowed = await content(id);
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toBe("EGRESS-ALLOWED-BODY");
    const ranged = await content(id, { ...apiKeyHeaders(), range: "bytes=0-5" });
    expect(ranged.status).toBe(206);
    expect(await ranged.text()).toBe("EGRESS");
    const skips = await srv.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, srv.tenantId),
          eq(auditLog.action, "tool_policy.confirmation_skipped"),
          eq(auditLog.resource_id, parseFileIdOrThrow(id)),
        ),
      );
    expect(skips[0]).toMatchObject({
      actor_id: srv.userId,
      resource_type: "file",
      metadata: expect.objectContaining({
        class: "egress",
        rule_id: "egress|workspace|*|*",
        actor: srv.userId,
      }),
    });
  });

  test("a file stored from a connector response follows that connector's Egress rule", async () => {
    const stored = await upload("connector-output.json", "CONNECTOR-OUTPUT-BODY");
    const uploaded = await upload("plain-upload.txt", "PLAIN-UPLOAD-BODY");
    await srv.db.insert(fileLinks).values({
      tenant_id: srv.tenantId,
      file_id: parseFileIdOrThrow(stored),
      resource_type: "connector",
      resource_id: connectorId,
      role: "call_output",
    });

    await setEgressRules([
      { connector_id: null, mode: "allow" },
      { connector_id: connectorId, mode: "ask" },
    ]);
    const asked = await content(stored);
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({
      code: "approval_required",
      details: { reason: { class: "egress", scope: "connector" } },
    });
    expect((await content(uploaded)).status).toBe(200);

    await setEgressRules([{ connector_id: connectorId, mode: "allow" }]);
    const allowed = await content(stored);
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toBe("CONNECTOR-OUTPUT-BODY");
    expect((await content(uploaded)).status).toBe(409);
  });

  test("a version download follows the same rule", async () => {
    await setEgressRules([]);
    const id = await upload("egress-version.txt", "EGRESS-VERSION-BODY");
    const version = (headers: Record<string, string>) =>
      fetch(`${srv.baseUrl}/v1/files/${id}/versions/1/content`, { headers });
    const asked = await version(apiKeyHeaders());
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: "approval_required" });
    const cockpit = await version(await browserSessionHeaders(srv, srv.userId));
    expect(cockpit.status).toBe(200);
    expect(await cockpit.text()).toBe("EGRESS-VERSION-BODY");
    await setEgressRules([{ connector_id: null, mode: "allow" }]);
    expect((await version(apiKeyHeaders())).status).toBe(200);
  });
});
