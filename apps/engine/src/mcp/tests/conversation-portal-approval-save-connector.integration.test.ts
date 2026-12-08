import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { issueBrowserSession } from "../../auth/browser-session.ts";
import { generateAccessToken } from "../../auth/oauth/tokens.ts";
import { setConfigKey } from "../../config/loader.ts";
import {
  withConnectorInspection,
  withConnectorProbe,
  withConnectorValidation,
} from "../../conversations/authoring-state/index.ts";
import { validateConnectorDraft } from "../../conversations/connector-draft.ts";
import { appendSnapshot } from "../../conversations/draft.ts";
import type { ConnectorDraftDocument, DraftDocument } from "../../conversations/types.ts";
import {
  connectors,
  conversationElicitations,
  conversations,
  conversationToolCalls,
  mcpOauthAccessTokens,
  mcpOauthClients,
  mcpTasks,
  users,
} from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
const OAUTH_CLIENT_ID = "portal-approval-mcp-client";

beforeAll(async () => {
  testEnv.MASTER_KEY = "c".repeat(64);
  testEnv.LLM_PROVIDER = "mock";
  suite = await startMcpTestSuite("portal-approval-save-connector", { withQueue: true });
  await setConfigKey("server.public_base_url", suite.http.baseUrl, { force: true });
  await suite.http.db
    .insert(mcpOauthClients)
    .values({ client_id: OAUTH_CLIENT_ID, scope: "mcp:authoring" });
});

async function issueOauthToken(): Promise<{ id: string; plaintext: string }> {
  const token = generateAccessToken();
  const [row] = await suite.http.db
    .insert(mcpOauthAccessTokens)
    .values({
      tenant_id: suite.http.tenantId,
      client_id: OAUTH_CLIENT_ID,
      user_id: suite.http.userId,
      prefix: token.prefix,
      token_sha256: token.hash,
      scope: "mcp:authoring",
      resource: `${suite.http.baseUrl}/mcp`,
      expires_at: new Date(Date.now() + 60 * 60_000), // allow-wall-clock: live token fixture
    })
    .returning({ id: mcpOauthAccessTokens.id });
  if (!row) throw new Error("oauth token seed failed");
  return { id: row.id, plaintext: token.plaintext };
}

async function expireOauthToken(id: string): Promise<void> {
  await suite.http.db
    .update(mcpOauthAccessTokens)
    .set({ expires_at: new Date(Date.now() - 60_000) }) // allow-wall-clock: lapsed token fixture
    .where(eq(mcpOauthAccessTokens.id, id));
}

afterAll(async () => {
  await suite.cleanup();
});

function parseEnvelope(result: unknown): Record<string, unknown> {
  const r = result as { content?: Array<{ type: string; text?: string }> };
  const item = r.content?.[0];
  return JSON.parse(item?.type === "text" ? (item.text ?? "{}") : "{}") as Record<string, unknown>;
}

function mcpOAuthDraft(slug: string): DraftDocument {
  const connector: ConnectorDraftDocument = {
    name: slug,
    slug,
    driver: "mcp",
    environment: "prod",
    auth_type: "oauth2",
    base_url: `https://${slug}.example.test/mcp`,
    config: { mcp: { transport: "http", auth: { kind: "oauth2" } } },
  };
  const base: DraftDocument = {
    mode: "connector_authoring",
    connector,
    workflow: { name: "", steps: [] },
  };
  const validated = withConnectorValidation(
    withConnectorInspection(base),
    { ...connector, validation: validateConnectorDraft(connector, []) },
    true,
    "validated",
  );
  return withConnectorProbe(
    validated,
    {
      ...validated.connector,
      latest_probe: {
        ok: false,
        method: "POST",
        path: "/mcp",
        environment: "prod",
        status_code: 401,
        summary: "unauthorized",
        failure_code: "auth_rejected",
      },
    },
    false,
    "401 before sign-in",
  );
}

async function decide(
  approvalUrl: string,
  decision: "approve" | "decline",
  approverUserId = suite.http.userId,
): Promise<Response> {
  const login = await issueBrowserSession({
    db: suite.http.db,
    tenantId: suite.http.tenantId,
    userId: approverUserId,
    redirectTo: approvalUrl,
    via: "portal_approval_save_connector_test",
  });
  const headers = { cookie: login.headers.get("set-cookie") ?? "" };
  const page = await fetch(approvalUrl, { headers });
  const csrfToken = /name="csrf_token" value="([^"]+)"/.exec(await page.text())?.[1] ?? "";
  const grant = new URL(approvalUrl).searchParams.get("grant") ?? "";
  return await fetch(`${suite.http.baseUrl}/v1/tool-approvals/decide`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant, decision, csrf_token: csrfToken }).toString(),
  });
}

async function connectorRows(slug: string) {
  return suite.http.db
    .select()
    .from(connectors)
    .where(and(eq(connectors.tenant_id, suite.http.tenantId), eq(connectors.slug, slug)));
}

async function conversationStatus(conversationId: string): Promise<string | undefined> {
  const [row] = await suite.http.db
    .select({ status: conversations.status })
    .from(conversations)
    .where(
      and(eq(conversations.tenant_id, suite.http.tenantId), eq(conversations.id, conversationId)),
    );
  return row?.status;
}

async function respondTasks(conversationId: string) {
  return suite.http.db
    .select()
    .from(mcpTasks)
    .where(
      and(
        eq(mcpTasks.tenant_id, suite.http.tenantId),
        eq(mcpTasks.conversation_id, conversationId),
        eq(mcpTasks.kind, "respond_elicitation"),
      ),
    );
}

async function saveConnectorOutputs(conversationId: string) {
  const rows = await suite.http.db
    .select({ output: conversationToolCalls.output })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, suite.http.tenantId),
        eq(conversationToolCalls.conversation_id, conversationId),
        eq(conversationToolCalls.tool, "save_connector_draft"),
      ),
    );
  return rows.map((row) => JSON.stringify(row.output));
}

async function holdSaveConnector(slug: string) {
  const requesterToken = await issueOauthToken();
  const client = await suite.connectWithApiKey(requesterToken.plaintext);
  const [conversation] = await suite.http.db
    .insert(conversations)
    .values({ tenant_id: suite.http.tenantId, owner_id: suite.http.userId, status: "active" })
    .returning();
  if (!conversation) throw new Error("conversation seed failed");
  await appendSnapshot(suite.http.tenantId, conversation.id, mcpOAuthDraft(slug), suite.http.db);
  getMockProvider().setConversePlan(conversation.id, [
    { tool: "save_connector_draft", args: { environment: "prod" } },
    { text: "Saved. Sign in with the link." },
  ]);

  const append = await client.callTool({
    name: "conversation_append",
    arguments: {
      conversation_id: conversation.id,
      message: "Save the connector and give me the sign-in link.",
    },
  });
  expect(append.isError).toBe(false);

  await waitFor(async () => (await conversationStatus(conversation.id)) === "awaiting_input", {
    tries: 3000,
    sleepMs: 10,
    label: "held save_connector_draft",
  });
  const held = parseEnvelope(
    await client.callTool({
      name: "conversation_get",
      arguments: { conversation_id: conversation.id },
    }),
  ) as { status: string; pending_elicitation_id?: string; input?: { approval_url?: string } };
  expect(held.status).toBe("input_required");
  const approvalUrl = held.input?.approval_url ?? "";
  expect(approvalUrl).toContain("/v1/tool-approvals/decide");
  expect(await connectorRows(slug)).toHaveLength(0);
  return {
    conversationId: conversation.id,
    elicitationId: held.pending_elicitation_id ?? "",
    approvalUrl,
    requesterTokenId: requesterToken.id,
  };
}

describe("portal approval of a held save_connector_draft resumes the MCP conversation", () => {
  test("approval after the requester's OAuth access token lapsed runs the save once and a second click changes nothing", async () => {
    const slug = "portal-oauth-mcp";
    const held = await holdSaveConnector(slug);

    await expireOauthToken(held.requesterTokenId);
    const approved = await decide(held.approvalUrl, "approve");
    expect(approved.status).toBe(200);
    expect(await approved.text()).toContain("The assistant continues now.");

    const saved = await waitFor(
      async () => {
        const rows = await connectorRows(slug);
        return rows[0]?.needs_reauth ? rows : null;
      },
      { tries: 1500, sleepMs: 20, label: "connector saved after portal approval" },
    );
    expect(saved).toHaveLength(1);

    await waitFor(
      async () => {
        const [row] = await suite.http.db
          .select({ status: conversationElicitations.status })
          .from(conversationElicitations)
          .where(eq(conversationElicitations.id, held.elicitationId));
        return row?.status === "resolved" ? row : null;
      },
      { tries: 1500, sleepMs: 20, label: "approval elicitation resolved" },
    );
    await waitFor(
      async () => {
        const [row] = await respondTasks(held.conversationId);
        if (row?.failure_reason) throw new Error(`resume failed: ${row.failure_reason}`);
        return row?.result ? row : null;
      },
      { tries: 1500, sleepMs: 20, label: "resume turn completed" },
    );
    const outputs = await saveConnectorOutputs(held.conversationId);
    expect(outputs.some((output) => output.includes("needs_sign_in"))).toBe(true);
    expect(outputs.some((output) => output.includes("/mcp/authorize"))).toBe(true);

    const refreshedClient = await suite.connectWithApiKey((await issueOauthToken()).plaintext);
    const after = parseEnvelope(
      await refreshedClient.callTool({
        name: "conversation_get",
        arguments: { conversation_id: held.conversationId },
      }),
    );
    expect(after.status).not.toBe("input_required");
    expect(after.pending_elicitation_id).toBeUndefined();

    const again = await decide(held.approvalUrl, "approve");
    expect(again.status).toBeLessThan(500);
    expect(await again.text()).not.toContain("The assistant continues now.");
    expect(await connectorRows(slug)).toHaveLength(1);
    expect(await respondTasks(held.conversationId)).toHaveLength(1);
  }, 90_000);

  test("another person's approval after the requester's credential lapsed does not run the held call as them", async () => {
    const slug = "portal-oauth-mcp-other-approver";
    const held = await holdSaveConnector(slug);
    const [admin] = await suite.http.db
      .insert(users)
      .values({
        tenant_id: suite.http.tenantId,
        email: "other-approver@portal-approval.test.local",
        role_id: await builtinRoleId(suite.http.db, "admin"),
      })
      .returning({ id: users.id });
    if (!admin) throw new Error("approver seed failed");

    await expireOauthToken(held.requesterTokenId);
    const approved = await decide(held.approvalUrl, "approve", admin.id);
    expect(approved.status).toBe(200);
    expect(await approved.text()).not.toContain("The assistant continues now.");

    expect(await respondTasks(held.conversationId)).toHaveLength(0);
    expect(await connectorRows(slug)).toHaveLength(0);
    expect(await conversationStatus(held.conversationId)).toBe("awaiting_input");
  }, 90_000);
});
