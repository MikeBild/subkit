import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import {
  conversationElicitations,
  executions,
  toolApprovals,
  users,
  workflowExecutionAuthorities,
  workflows,
} from "../../db/schema/index.ts";
import {
  cannedOpenMeteoBerlinPlan,
  getMockProvider,
  resetMockProvider,
} from "../../llm/mock-provider.ts";
import { handleConversationTool } from "../../mcp/capabilities/conversations.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createDeterministicHexFactory } from "../../test-helpers/determinism/ids.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
let weather: Server;
let weatherBase = "";
let sequence = 0;
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;
const SLUG = "berlin-tomorrow-weather";

const FORECAST = {
  daily: {
    time: ["2026-12-07", "2026-12-08"],
    temperature_2m_max: [6.2, 5.1],
    temperature_2m_min: [0.4, -1.2],
    precipitation_sum: [3.6, 0.2],
  },
};

const nextKeyHex = createDeterministicHexFactory(0xf1a1);

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  resetMockProvider();
  weather = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(FORECAST));
  });
  await new Promise<void>((resolve) => weather.listen(0, "127.0.0.1", () => resolve()));
  weatherBase = `http://127.0.0.1:${(weather.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-final-run-link");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  if (weather) await new Promise<void>((resolve) => weather.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

async function person() {
  const label = `link-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@final-run-link.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  const plaintext = `wf_live_${nextKeyHex(16)}`;
  await srv.testDb.pool.query(
    "INSERT INTO subkit.api_keys (tenant_id, user_id, prefix, token_sha256, scopes) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [
      srv.tenantId,
      user.id,
      plaintext.slice(0, 12),
      createHash("sha256").update(plaintext).digest("hex"),
      JSON.stringify(["*"]),
    ],
  );
  return {
    user_id: user.id,
    cli: {
      authorization: `Bearer ${plaintext}`,
      "content-type": "application/json",
      "x-subkit-client": "subkit",
    },
    browser: { ...(await browserSessionHeaders(srv, user.id)), "x-subkit-client": "cockpit" },
  };
}

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = { text };
  }
  return { status: response.status, body: parsed };
}

async function pending(conversation_id: string) {
  return srv.db
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.conversation_id, conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
}

async function offWebCreation() {
  const who = await person();
  const created = await createConversation(
    { tenant_id: srv.tenantId, actor_id: who.user_id },
    srv.db,
  );
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, cannedOpenMeteoBerlinPlan(weatherBase));
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, who.cli, {
    message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
  });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  const open = await pending(conversation_id);
  expect(open).toHaveLength(1);
  const [card] = open;
  if (!card) throw new Error("no final card");
  const input = card.input as Record<string, unknown>;
  const url = input.approval_url;
  if (typeof url !== "string") throw new Error(`no link on the card: ${JSON.stringify(input)}`);
  const grant = new URL(url).searchParams.get("grant") ?? "";
  return { ...who, conversation_id, card, input, url, grant };
}

async function nothingWritten() {
  const [workflow] = await srv.db
    .select()
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, SLUG),
        isNull(workflows.deleted_at),
      ),
    );
  if (!workflow) return { authorities: 0, runs: 0, active: false };
  const [authorities, runs] = await Promise.all([
    srv.db
      .select()
      .from(workflowExecutionAuthorities)
      .where(eq(workflowExecutionAuthorities.workflow_id, workflow.id)),
    srv.db.select().from(executions).where(eq(executions.workflow_id, workflow.id)),
  ]);
  return {
    authorities: authorities.length,
    runs: runs.length,
    active: workflow.current_version_id !== null,
    workflow,
  };
}

async function approvalOf(input: Record<string, unknown>) {
  const marker = input.final_run_link as { approval_id: string };
  const [row] = await srv.db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.id, marker.approval_id));
  if (!row) throw new Error("no approval row behind the link");
  return row;
}

async function cleanSlug() {
  await srv.db.execute(
    sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${SLUG}`,
  );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = 'open-meteo'`,
  );
}

async function clickMainAction(
  conversation_id: string,
  elicitation_id: string,
  headers: Record<string, string>,
) {
  const path = `/v1/conversations/${conversation_id}/workflow-reviews`;
  const first = await send(path, headers, { elicitation_id });
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  const grant = (first.body.suggested_actions as { grant: Record<string, unknown> | null }).grant;
  if (!grant) throw new Error(`no suggested grant: ${JSON.stringify(first.body)}`);
  const prepared = await send(path, headers, {
    elicitation_id,
    activate: true,
    grant: { ...grant, valid_until: null, max_runs: null },
    schedule: null,
  });
  expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
  return send(`${path}/${prepared.body.receipt_id}/finalize`, headers, {
    expected_snapshot_digest: prepared.body.snapshot_digest,
    start_run: true,
    approval_source: "click",
  });
}

const resolve = (grant: string, headers: Record<string, string>) =>
  send("/v1/final-run-links/resolve", headers, { grant });

function mcpPrincipal(user_id: string) {
  return {
    provider: "api_key",
    kind: "user" as const,
    id: user_id,
    tenant_id: srv.tenantId,
    roles: ["admin"],
  };
}

function mcpJson(result: { content: Array<{ text: string }> }): Record<string, unknown> {
  return JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>;
}

describe("the final run off the web ends at one card behind a link", () => {
  test("a CLI creation opens the final card with a link to it and writes nothing", async () => {
    const c = await offWebCreation();
    try {
      expect(c.url.startsWith(`${srv.baseUrl}/v1/tool-approvals/decide?grant=`)).toBe(true);
      expect(c.input.commit_intent).toMatchObject({ kind: "save_workflow_draft" });
      expect(
        (c.input.commit_intent as { payload: Record<string, unknown> }).payload,
      ).not.toHaveProperty("approval_id");
      const approval = await approvalOf(c.input);
      expect(approval.tool).toBe("final_run_card");
      expect(approval.principal_id).toBe(c.user_id);
      expect(approval.granted_at).toBeNull();
      expect(approval.consumed_at).toBeNull();
      expect(approval.expires_at.getTime() - approval.created_at.getTime()).toBe(
        24 * 60 * 60 * 1000,
      );
      const after = await nothingWritten();
      expect(after.active).toBe(false);
      expect(after.authorities).toBe(0);
      expect(after.runs).toBe(0);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("the link opens that card in Cockpit, the owner's click runs it once, and the link cannot be used again", async () => {
    const c = await offWebCreation();
    try {
      const portal = await app.request(new URL(c.url).pathname + new URL(c.url).search);
      expect(portal.status).toBe(302);
      const target = new URL(portal.headers.get("location") ?? "", srv.baseUrl);
      expect(target.pathname).toBe("/cockpit/final-run");
      expect(target.searchParams.get("grant")).toBe(c.grant);

      const opened = await resolve(c.grant, c.browser);
      expect(opened.status, JSON.stringify(opened.body)).toBe(200);
      expect(opened.body).toMatchObject({
        status: "open",
        conversation_id: c.conversation_id,
        elicitation_id: c.card.id,
      });

      const done = await clickMainAction(c.conversation_id, c.card.id, c.browser);
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const after = await nothingWritten();
      expect(after.active).toBe(true);
      expect(after.authorities).toBe(1);
      expect(after.runs).toBe(1);
      expect((await approvalOf(c.input)).consumed_at).not.toBeNull();

      const replay = await resolve(c.grant, c.browser);
      expect(replay.body).toMatchObject({ status: "used" });
      expect(replay.body).not.toHaveProperty("elicitation_id");
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("another signed-in user cannot open the link", async () => {
    const c = await offWebCreation();
    try {
      const other = await person();
      const refused = await resolve(c.grant, other.browser);
      expect(refused.body).toMatchObject({ status: "forbidden" });
      expect(refused.body).not.toHaveProperty("elicitation_id");
      expect(await pending(c.conversation_id)).toHaveLength(1);
      expect((await approvalOf(c.input)).consumed_at).toBeNull();
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("an expired link is refused", async () => {
    const c = await offWebCreation();
    try {
      await srv.db
        .update(toolApprovals)
        .set({ expires_at: sql`now() - interval '1 minute'` })
        .where(
          eq(toolApprovals.id, (c.input.final_run_link as { approval_id: string }).approval_id),
        );
      const refused = await resolve(c.grant, c.browser);
      expect(refused.body).toMatchObject({ status: "expired" });
      expect(refused.body).not.toHaveProperty("elicitation_id");
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("declining on the card uses the link up and writes nothing", async () => {
    const c = await offWebCreation();
    try {
      const declined = await send(
        `/v1/conversations/${c.conversation_id}/cards/${c.card.id}/act`,
        c.browser,
        { action: "answer", output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);
      expect((await approvalOf(c.input)).consumed_at).not.toBeNull();
      expect((await resolve(c.grant, c.browser)).body).toMatchObject({ status: "used" });
      expect((await nothingWritten()).active).toBe(false);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("the approval portal never decides a final-run link", async () => {
    const c = await offWebCreation();
    try {
      const form = new URLSearchParams({ grant: c.grant, decision: "approve", csrf_token: "x" });
      const posted = await app.request("/v1/tool-approvals/decide", {
        method: "POST",
        headers: {
          ...c.browser,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      expect(posted.status).toBe(400);
      const approval = await approvalOf(c.input);
      expect(approval.granted_at).toBeNull();
      expect(approval.consumed_at).toBeNull();
      expect(await pending(c.conversation_id)).toHaveLength(1);
      expect((await nothingWritten()).active).toBe(false);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("a yes through the elicitation answer is refused and does not save the draft", async () => {
    const c = await offWebCreation();
    try {
      const answered = await send(
        `/v1/conversations/${c.conversation_id}/elicitations/${c.card.id}/respond`,
        c.cli,
        { output: { confirmed: true } },
      );
      expect(answered.status, JSON.stringify(answered.body)).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(answered.body)).toContain(c.url);
      expect(await pending(c.conversation_id)).toHaveLength(1);
      expect((await nothingWritten()).active).toBe(false);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("a typed yes on the CLI does not confirm the final card", async () => {
    const c = await offWebCreation();
    try {
      getMockProvider().setConversePlan(c.conversation_id, [{ text: "Open the link." }]);
      await send(`/v1/conversations/${c.conversation_id}/messages`, c.cli, { message: "ja" });
      const after = await nothingWritten();
      expect(after.active).toBe(false);
      expect(after.authorities).toBe(0);
      expect(after.runs).toBe(0);
      expect((await approvalOf(c.input)).consumed_at).toBeNull();
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("without a public address the CLI creation neither promises nor opens a final card", async () => {
    await setConfigKey("server.public_base_url", "", { force: true });
    try {
      const who = await person();
      const created = await createConversation(
        { tenant_id: srv.tenantId, actor_id: who.user_id },
        srv.db,
      );
      const conversation_id = created.conversation.id;
      getMockProvider().setConversePlan(conversation_id, cannedOpenMeteoBerlinPlan(weatherBase));
      const turn = await send(`/v1/conversations/${conversation_id}/messages`, who.cli, {
        message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
      });
      expect(turn.status, JSON.stringify(turn.body)).toBe(200);
      expect(await pending(conversation_id)).toHaveLength(0);
      const promised = await srv.db.execute(
        sql`SELECT count(*)::int AS n FROM conversation_tool_calls WHERE conversation_id = ${conversation_id} AND output::text LIKE '%final_run_card_follows%'`,
      );
      expect((promised.rows[0] as { n: number }).n).toBe(0);
      const approvals = await srv.db
        .select()
        .from(toolApprovals)
        .where(
          and(
            eq(toolApprovals.principal_id, who.user_id),
            eq(toolApprovals.tool, "final_run_card"),
          ),
        );
      expect(approvals).toHaveLength(0);
    } finally {
      await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
      await cleanSlug();
    }
  }, 180_000);
});

describe("MCP answers a final card with its link", () => {
  test("conversation_respond_elicitation returns the link and a human line, and saves nothing", async () => {
    const c = await offWebCreation();
    try {
      const result = await handleConversationTool({
        db: srv.db,
        principal: mcpPrincipal(c.user_id),
        name: "conversation_respond_elicitation",
        args: {
          conversation_id: c.conversation_id,
          elicitation_id: c.card.id,
          output: { confirmed: true },
        },
      });
      expect(result.isError).toBe(false);
      const body = mcpJson(result);
      expect(body).toMatchObject({
        status: "final_run_link",
        elicitation_id: c.card.id,
        approval_url: c.url,
      });
      expect((body.human_line as { de: string }).de).toContain("Link");
      const [card] = await pending(c.conversation_id);
      expect(card?.id).toBe(c.card.id);
      expect(card?.output).toBeNull();
      expect((await nothingWritten()).active).toBe(false);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("conversation_commit returns the link while the final card is open", async () => {
    const c = await offWebCreation();
    try {
      const result = await handleConversationTool({
        db: srv.db,
        principal: mcpPrincipal(c.user_id),
        name: "conversation_commit",
        args: { conversation_id: c.conversation_id },
      });
      expect(mcpJson(result)).toMatchObject({ status: "final_run_link", approval_url: c.url });
      expect((await nothingWritten()).active).toBe(false);
    } finally {
      await cleanSlug();
    }
  }, 180_000);
});
