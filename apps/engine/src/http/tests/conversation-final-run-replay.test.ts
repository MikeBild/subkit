import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { cancelConversationTurns } from "../../conversations/turns.ts";
import { conversationElicitations, conversationToolCalls, users } from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import {
  type ConverseMockStep,
  cannedOpenMeteoBerlinPlan,
  getMockProvider,
  resetMockProvider,
} from "../../llm/mock-provider.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
let upstream: Server;
let upstreamBase = "";
let sequence = 0;
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;
const REPORT_SLUG = "daily-repo-research-report";
const WEATHER_SLUG = "berlin-tomorrow-weather";
const PROMISE = "final_run_card_follows";
const NOT_SAVED = "draft was not saved";
const REPAIR = "Repair the steps below in THIS turn";

const PAYLOAD = {
  messages: [{ id: "m1" }],
  items: [{ sha: "abc1234" }],
  daily: {
    time: ["2026-12-07", "2026-12-08"],
    temperature_2m_max: [6.2, 5.1],
    temperature_2m_min: [0.4, -1.2],
    precipitation_sum: [3.6, 0.2],
  },
};

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  resetMockProvider();
  upstream = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(PAYLOAD));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  upstreamBase = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-final-run-replay");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  if (upstream) await new Promise<void>((resolve) => upstream.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

async function person() {
  const label = `replay-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@final-run-replay.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id: srv.tenantId, user_id: user.id },
    { ask_before_writing: false },
  );
  return {
    user_id: user.id,
    headers: { ...(await browserSessionHeaders(srv, user.id)), "x-subkit-client": "cockpit" },
  };
}

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function say(
  conversation_id: string,
  headers: Record<string, string>,
  message: string,
  plan: ConverseMockStep[],
) {
  getMockProvider().setConversePlan(conversation_id, plan);
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, headers, { message });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  return turn.body;
}

function finalRunCard(row: { tool_name: string; input: unknown }): boolean {
  const intent = (row.input as { commit_intent?: { kind?: unknown } } | null)?.commit_intent;
  return row.tool_name === "ask_user_confirm" && intent?.kind === "save_workflow_draft";
}

async function everyCard(conversation_id: string) {
  const rows = await srv.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.conversation_id, conversation_id));
  return rows.filter(finalRunCard);
}

async function toolOutputs(conversation_id: string) {
  return srv.db
    .select({ tool: conversationToolCalls.tool, output: conversationToolCalls.output })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id))
    .orderBy(asc(conversationToolCalls.created_at));
}

async function cleanSlugs() {
  for (const slug of [REPORT_SLUG, WEATHER_SLUG])
    await srv.db.execute(
      sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${slug}`,
    );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = 'open-meteo'`,
  );
}

function connectorSetup(): ConverseMockStep[] {
  const plan = cannedOpenMeteoBerlinPlan(upstreamBase);
  const focus = plan.findIndex((step) => "tool" in step && step.tool === "switch_authoring_focus");
  return plan.slice(0, focus + 1);
}

const REPORT_STEPS = [
  {
    kind: "request",
    id: "sent_list",
    method: "GET",
    connector_id: "$saved_connector_id",
    path: "/v1/messages",
    query: { q: "in:sent subject:report" },
    pagination: {
      strategy: "cursor",
      cursor_request_param: "pageToken",
      cursor_response_path: "nextPageToken",
      items_path: "messages",
    },
  },
  {
    kind: "request",
    id: "sent_messages",
    method: "GET",
    connector_id: "$saved_connector_id",
    for_each: "(sourceData) => [{ id: 'm1' }]",
    path: "/v1/messages/${item.id}",
  },
  {
    kind: "request",
    id: "commits",
    method: "GET",
    connector_id: "$saved_connector_id",
    path: "/v1/repos/example/commits",
    query: { since: "${scope.sent_list.data}" },
  },
  {
    kind: "transform",
    id: "compose",
    language: "javascript",
    expression: "return { raw: 'report' };",
  },
  {
    kind: "request",
    id: "send_report",
    method: "POST",
    connector_id: "$saved_connector_id",
    path: "/v1/messages/send",
    body: { raw: "${scope.compose.data.raw}" },
  },
];

function ineligibleReportPlan(): ConverseMockStep[] {
  return [
    ...connectorSetup(),
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: "Daily repo research report" },
          { op: "add", path: "/slug", value: REPORT_SLUG },
          {
            op: "add",
            path: "/description",
            value: "Researches repository changes daily and mails a report.",
          },
          ...REPORT_STEPS.map((value) => ({ op: "add", path: "/steps/-", value })),
        ],
      },
    },
    { tool: "save_workflow_draft", args: {} },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: { input: {} } },
    { tool: "save_workflow_draft", args: {} },
    { tool: "review_workflow_automation", args: { workflow_id: "$saved_workflow_id" } },
    { text: "The report workflow is saved." },
  ];
}

function replies(body: Record<string, unknown>): string {
  return JSON.stringify(body.events ?? body);
}

describe("replay: the approval loop that opened three final-run cards", () => {
  test("an ineligible draft gets no card and no promise across the replayed turns, and a later save wins over an early refusal", async () => {
    const who = await person();
    const { conversation } = await createConversation(
      { tenant_id: srv.tenantId, actor_id: who.user_id },
      srv.db,
    );
    const id = conversation.id;
    try {
      const turns = [
        await say(
          id,
          who.headers,
          "Build a daily repo research report that lists my sent reports, reads new commits and mails a summary.",
          ineligibleReportPlan(),
        ),
        await say(
          id,
          who.headers,
          "Why can't automatic runs of this workflow be approved? Rebuild the blocking steps so an approval covers them.",
          [
            {
              tool: "edit_workflow_patch",
              args: {
                patches: [
                  {
                    op: "replace",
                    path: "/description",
                    value: "Researches repository changes daily and mails a short report.",
                  },
                ],
              },
            },
            { tool: "inspect_workflow_draft", args: {} },
            { tool: "validate_draft", args: {} },
            { tool: "dry_run_workflow", args: { input: {} } },
            { tool: "save_workflow_draft", args: {} },
            { tool: "review_workflow_automation", args: { workflow_id: "$saved_workflow_id" } },
            { text: "I rebuilt the steps and saved the change." },
          ],
        ),
        await say(id, who.headers, "what now?", [{ text: "The steps still need repair." }]),
        await say(id, who.headers, "ok", [{ text: "The steps still need repair." }]),
        await say(id, who.headers, "save it", [
          { tool: "save_workflow_draft", args: {} },
          { text: "Saved." },
        ]),
      ];

      expect(await everyCard(id)).toHaveLength(0);

      const outputs = await toolOutputs(id);
      expect(JSON.stringify(outputs)).not.toContain(PROMISE);

      const saves = outputs.filter((call) => call.tool === "save_workflow_draft");
      expect(
        saves.length,
        JSON.stringify(outputs.map((o) => [o.tool, JSON.stringify(o.output).slice(0, 300)])),
      ).toBeGreaterThanOrEqual(2);
      const refused = saves[0]?.output as { error?: unknown } | null;
      expect(refused?.error).toBe("workflow_not_ready");
      const repaired = saves.find((call) => JSON.stringify(call.output).includes(REPAIR));
      expect(repaired, JSON.stringify(saves.map((s) => s.output))).toBeDefined();

      for (const body of turns) {
        expect(replies(body)).not.toContain(PROMISE);
        expect(replies(body)).not.toContain(NOT_SAVED);
      }
    } finally {
      await cancelConversationTurns(srv.db, srv.tenantId, id).catch(() => undefined);
      await cleanSlugs();
    }
  }, 240_000);

  test("an eligible draft opens exactly one card, and what now after answering opens no second one", async () => {
    const who = await person();
    const { conversation } = await createConversation(
      { tenant_id: srv.tenantId, actor_id: who.user_id },
      srv.db,
    );
    const id = conversation.id;
    try {
      await say(
        id,
        who.headers,
        "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
        cannedOpenMeteoBerlinPlan(upstreamBase),
      );
      const cards = await everyCard(id);
      expect(cards).toHaveLength(1);
      const [card] = cards;
      if (!card) throw new Error("no card");
      const declined = await send(
        `/v1/conversations/${id}/elicitations/${card.id}/respond`,
        who.headers,
        { output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);

      const after = await say(id, who.headers, "what now?", [
        { tool: "review_workflow_automation", args: { workflow_id: "$saved_workflow_id" } },
        { text: "You can turn it on whenever you like." },
      ]);
      expect(await everyCard(id)).toHaveLength(1);
      expect(replies(after)).not.toContain(PROMISE);
    } finally {
      await cancelConversationTurns(srv.db, srv.tenantId, id).catch(() => undefined);
      await cleanSlugs();
    }
  }, 240_000);
});
