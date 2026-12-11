import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { expireElicitationAndReactivate } from "../../conversations/elicitations.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { cancelConversationTurns } from "../../conversations/turns.ts";
import {
  conversationElicitations,
  conversationMessages,
  conversations,
  conversationToolCalls,
  executions,
  users,
  workflowExecutionAuthorities,
  workflows,
} from "../../db/schema/index.ts";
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
let weather: Server;
let weatherBase = "";
let otherWeather: Server;
let otherBase = "";
let sequence = 0;
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;
const SLUG = "berlin-tomorrow-weather";
const OTHER = "wetter-zwei";
const ASK_AGAIN =
  "Frag mich erneut: \u201eSpeichern, im Echtbetrieb einschalten, einmal ausf\u00fchren?\u201c";

const FORECAST = {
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
  weather = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(FORECAST));
  });
  await new Promise<void>((resolve) => weather.listen(0, "127.0.0.1", () => resolve()));
  weatherBase = `http://127.0.0.1:${(weather.address() as AddressInfo).port}`;
  otherWeather = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(FORECAST));
  });
  await new Promise<void>((resolve) => otherWeather.listen(0, "127.0.0.1", () => resolve()));
  otherBase = `http://127.0.0.1:${(otherWeather.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-final-run-reask");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  if (weather) await new Promise<void>((resolve) => weather.close(() => resolve()));
  if (otherWeather) await new Promise<void>((resolve) => otherWeather.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

async function person(askBeforeWriting: boolean) {
  const label = `reask-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@final-run.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id: srv.tenantId, user_id: user.id },
    { ask_before_writing: askBeforeWriting },
  );
  const headers = {
    ...(await browserSessionHeaders(srv, user.id)),
    "x-subkit-client": "cockpit",
  };
  return { user_id: user.id, headers };
}

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

function untilDryRun(
  slug: string,
  tail: ConverseMockStep[],
  base = weatherBase,
): ConverseMockStep[] {
  const plan = JSON.parse(
    JSON.stringify(cannedOpenMeteoBerlinPlan(base))
      .replaceAll(SLUG, slug)
      .replaceAll("Open-Meteo", base === weatherBase ? "Open-Meteo" : "Wetterquelle"),
  ) as ConverseMockStep[];
  const dryRun = plan.findIndex((step) => "tool" in step && step.tool === "dry_run_workflow");
  return [...plan.slice(0, dryRun + 1), ...tail];
}

async function creation(
  who: { user_id: string; headers: Record<string, string> },
  plan: ConverseMockStep[],
) {
  const created = await createConversation(
    { tenant_id: srv.tenantId, actor_id: who.user_id },
    srv.db,
  );
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, plan);
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, who.headers, {
    message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
  });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  return conversation_id;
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

function isFinalCard(row: { tool_name: string; input: unknown }): boolean {
  const intent = (row.input as { commit_intent?: { kind?: unknown } } | null)?.commit_intent;
  return row.tool_name === "ask_user_confirm" && intent?.kind === "save_workflow_draft";
}

async function cards(conversation_id: string) {
  const rows = await srv.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.conversation_id, conversation_id))
    .orderBy(asc(conversationElicitations.created_at));
  return rows.filter(isFinalCard);
}

async function openCard(conversation_id: string) {
  const open = (await cards(conversation_id)).filter((card) => card.status === "pending");
  expect(open).toHaveLength(1);
  const [card] = open;
  if (!card) throw new Error("no open final card");
  return card;
}

async function toolCalls(conversation_id: string) {
  return srv.db
    .select({ tool: conversationToolCalls.tool, input: conversationToolCalls.input })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id))
    .orderBy(asc(conversationToolCalls.created_at));
}

async function userTexts(conversation_id: string) {
  const rows = await srv.db
    .select({ role: conversationMessages.role, content: conversationMessages.content })
    .from(conversationMessages)
    .where(eq(conversationMessages.conversation_id, conversation_id))
    .orderBy(asc(conversationMessages.created_at));
  return rows
    .filter((row) => row.role === "user")
    .map((row) => (row.content as { text?: string }).text);
}

async function runsOf(workflow_id: string) {
  return srv.db
    .select({ id: executions.id })
    .from(executions)
    .where(eq(executions.workflow_id, workflow_id));
}

async function workflowRow(slug: string) {
  const [row] = await srv.db
    .select()
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, slug),
        isNull(workflows.deleted_at),
      ),
    );
  return row ?? null;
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
  const done = await send(`${path}/${prepared.body.receipt_id}/finalize`, headers, {
    expected_snapshot_digest: prepared.body.snapshot_digest,
    start_run: true,
    approval_source: "click",
  });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  await cancelConversationTurns(srv.db, srv.tenantId, conversation_id);
}

async function confirmedOnce(slug: string) {
  const row = await workflowRow(slug);
  if (!row) throw new Error(`${slug} was not saved`);
  expect(row.lifecycle).toBe("active");
  const authorities = await srv.db
    .select()
    .from(workflowExecutionAuthorities)
    .where(eq(workflowExecutionAuthorities.workflow_id, row.id));
  expect(authorities.map((authority) => authority.execution_environment)).toEqual(["prod"]);
  const runs = await srv.db
    .select({ mode: executions.execution_mode })
    .from(executions)
    .where(eq(executions.workflow_id, row.id));
  expect(runs.filter((run) => run.mode === "prod")).toHaveLength(1);
}

async function target(conversation_id: string) {
  const [row] = await srv.db
    .select({ target: conversations.target_workflow_id })
    .from(conversations)
    .where(eq(conversations.id, conversation_id));
  return row?.target ?? null;
}

async function clean() {
  for (const slug of [SLUG, OTHER])
    await srv.db.execute(
      sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${slug}`,
    );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND (slug LIKE 'open-meteo%' OR slug LIKE 'wetterquelle%') AND deleted_at IS NULL`,
  );
}

describe("asking again always opens a fresh final-run card", () => {
  for (const askBeforeWriting of [true, false])
    test(`ask first ${askBeforeWriting ? "on" : "off"}: after the card expired, asking again opens a new card even when the agent only answers`, async () => {
      const who = await person(askBeforeWriting);
      const conversation_id = await creation(
        who,
        untilDryRun(SLUG, [{ text: "The trial run worked." }]),
      );
      try {
        const first = await openCard(conversation_id);
        await expireElicitationAndReactivate(
          { tenant_id: srv.tenantId, conversation_id, id: first.id },
          srv.db,
        );
        await say(conversation_id, who.headers, ASK_AGAIN, [
          { text: "Ich frage dich erneut auf der Karte." },
        ]);
        const fresh = await openCard(conversation_id);
        expect(fresh.id).not.toBe(first.id);
        await clickMainAction(conversation_id, fresh.id, who.headers);
        await confirmedOnce(SLUG);
      } finally {
        await clean();
      }
    }, 180_000);

  test("ask first on: after not now, asking to run it opens a new card, and other replies do not", async () => {
    const who = await person(true);
    const conversation_id = await creation(
      who,
      untilDryRun(SLUG, [{ text: "The trial run worked." }]),
    );
    try {
      const first = await openCard(conversation_id);
      getMockProvider().setConversePlan(conversation_id, [{ text: "Okay, nothing changed." }]);
      const declined = await send(
        `/v1/conversations/${conversation_id}/elicitations/${first.id}/respond`,
        who.headers,
        { output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);
      await cancelConversationTurns(srv.db, srv.tenantId, conversation_id);
      await say(conversation_id, who.headers, "Danke, das war alles.", [{ text: "Gern." }]);
      expect((await cards(conversation_id)).filter((c) => c.status === "pending")).toHaveLength(0);
      await say(conversation_id, who.headers, "F\u00fchre ihn jetzt aus.", [
        { tool: "dry_run_workflow", args: { input: {} } },
        { text: "The card below runs it." },
      ]);
      const fresh = await openCard(conversation_id);
      expect(fresh.id).not.toBe(first.id);
      await clickMainAction(conversation_id, fresh.id, who.headers);
      await confirmedOnce(SLUG);
    } finally {
      await clean();
    }
  }, 180_000);
});

describe("run_workflow acts on the workflow it names", () => {
  test("in a chat with an open card, running another saved workflow calls that workflow, not a draft run", async () => {
    const who = await person(true);
    const firstChat = await creation(who, untilDryRun(SLUG, [{ text: "Trial ok." }]));
    try {
      const saved = await send(`/v1/conversations/${firstChat}/messages`, who.headers, {
        message: "ja",
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      await cancelConversationTurns(srv.db, srv.tenantId, firstChat);
      const active = await workflowRow(SLUG);
      if (!active?.current_version_id) throw new Error("the first workflow was not confirmed");
      await srv.db.update(workflows).set({ is_tool: false }).where(eq(workflows.id, active.id));

      const secondChat = await creation(
        who,
        untilDryRun(OTHER, [{ text: "Trial ok." }], otherBase),
      );
      const draftCard = await openCard(secondChat);
      const runsBefore = await runsOf(active.id);
      const before = (await toolCalls(secondChat)).length;
      await say(secondChat, who.headers, `F\u00fchre den Workflow ${SLUG} aus.`, [
        { tool: "run_workflow", args: { workflow: SLUG, input: {} } },
        { text: "Done." },
      ]);
      const turn = (await toolCalls(secondChat)).slice(before);
      expect(turn.map((call) => call.tool)).not.toContain("dry_run_workflow");
      const run = turn.find((call) => call.tool === "run_workflow");
      expect(run?.input).toMatchObject({ workflow: SLUG });
      expect((await runsOf(active.id)).length).toBe(runsBefore.length + 1);
      expect((await openCard(secondChat)).id).toBe(draftCard.id);
      expect(await workflowRow(OTHER)).toBeNull();
    } finally {
      await clean();
    }
  }, 240_000);
});

describe("run_workflow for a saved, never confirmed workflow leaves the open card alone", () => {
  for (const askBeforeWriting of [true, false])
    test(`ask first ${askBeforeWriting ? "on" : "off"}: the open draft keeps its card and target, and the named workflow is not run`, async () => {
      const who = await person(askBeforeWriting);
      const firstChat = await creation(who, untilDryRun(SLUG, [{ text: "Trial ok." }]));
      try {
        const saved = await send(`/v1/conversations/${firstChat}/messages`, who.headers, {
          message: "nur speichern",
        });
        expect(saved.status, JSON.stringify(saved.body)).toBe(200);
        await cancelConversationTurns(srv.db, srv.tenantId, firstChat);
        const savedOnly = await workflowRow(SLUG);
        if (!savedOnly) throw new Error("nur speichern saved nothing");
        expect(savedOnly.current_version_id).toBeNull();

        const secondChat = await creation(
          who,
          untilDryRun(OTHER, [{ text: "Trial ok." }], otherBase),
        );
        const draftCard = await openCard(secondChat);
        const targetBefore = await target(secondChat);
        const before = (await toolCalls(secondChat)).length;
        await say(secondChat, who.headers, `F\u00fchre den Workflow ${SLUG} aus.`, [
          { tool: "run_workflow", args: { workflow: SLUG, input: {} } },
          { text: "Done." },
        ]);
        const turn = (await toolCalls(secondChat)).slice(before);
        expect(turn.map((call) => call.tool)).not.toContain("dry_run_workflow");
        const run = turn.find((call) => call.tool === "run_workflow");
        expect(run?.input).toMatchObject({ workflow: SLUG });
        expect(await runsOf(savedOnly.id)).toHaveLength(0);
        expect(await target(secondChat)).toBe(targetBefore);
        const still = await openCard(secondChat);
        expect(still.id).toBe(draftCard.id);
        expect(still.input).toEqual(draftCard.input);
        await clickMainAction(secondChat, still.id, who.headers);
        await confirmedOnce(OTHER);
      } finally {
        await clean();
      }
    }, 240_000);
});

describe("typed final-run replies stay in the transcript", () => {
  for (const reply of ["ja", "nur speichern"])
    test(`typed "${reply}" is saved as the person's message`, async () => {
      const who = await person(true);
      const conversation_id = await creation(who, untilDryRun(SLUG, [{ text: "Trial ok." }]));
      try {
        const card = await openCard(conversation_id);
        const answered = await send(`/v1/conversations/${conversation_id}/messages`, who.headers, {
          message: reply,
        });
        expect(answered.status, JSON.stringify(answered.body)).toBe(200);
        await cancelConversationTurns(srv.db, srv.tenantId, conversation_id);
        expect((await userTexts(conversation_id)).at(-1)).toBe(reply);
        const [closed] = await srv.db
          .select({ output: conversationElicitations.output })
          .from(conversationElicitations)
          .where(eq(conversationElicitations.id, card.id));
        expect(closed?.output).toMatchObject({
          confirmed: true,
          saved_only: reply === "nur speichern",
        });
      } finally {
        await clean();
      }
    }, 180_000);
});

describe("the chat header tells the truth after not now", () => {
  test("ask first off: a declined final card does not read as saved", async () => {
    const who = await person(false);
    const conversation_id = await creation(who, untilDryRun(SLUG, [{ text: "Trial ok." }]));
    try {
      const card = await openCard(conversation_id);
      expect((await workflowRow(SLUG))?.current_version_id ?? null).toBeNull();
      getMockProvider().setConversePlan(conversation_id, [{ text: "Okay, nothing changed." }]);
      const declined = await send(
        `/v1/conversations/${conversation_id}/elicitations/${card.id}/respond`,
        who.headers,
        { output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);
      await cancelConversationTurns(srv.db, srv.tenantId, conversation_id);
      const response = await app.request(`/v1/conversations/${conversation_id}`, {
        headers: who.headers,
      });
      const body = (await response.json()) as { resume_summary?: { stage?: string } | null };
      expect(body.resume_summary?.stage).toBe("workflow_ready_to_commit");
    } finally {
      await clean();
    }
  }, 180_000);
});
