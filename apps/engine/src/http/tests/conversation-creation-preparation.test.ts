import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import {
  auditLog,
  connectors,
  conversationElicitations,
  conversationToolCalls,
  users,
  workflows,
  workflowsSchedules,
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
import { createSchedule } from "../../scheduler/repo.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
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
const CRON = "0 7 * * *";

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
  srv = await createHttpTestServer("conversation-creation-preparation");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterEach(async () => {
  await srv.db.execute(
    sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${SLUG}`,
  );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = 'open-meteo'`,
  );
});

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  if (weather) await new Promise<void>((resolve) => weather.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

async function person() {
  const label = `creation-prep-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@creation-prep.test.local`,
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

async function turn(
  who: { user_id: string; headers: Record<string, string> },
  plan: ConverseMockStep[],
  conversation_id?: string,
) {
  const id =
    conversation_id ??
    (await createConversation({ tenant_id: srv.tenantId, actor_id: who.user_id }, srv.db))
      .conversation.id;
  getMockProvider().setConversePlan(id, plan);
  const response = await send(`/v1/conversations/${id}/messages`, who.headers, {
    message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
  });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const open = await srv.db
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.conversation_id, id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  const calls = await srv.db
    .select({ tool: conversationToolCalls.tool, output: conversationToolCalls.output })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, id))
    .orderBy(asc(conversationToolCalls.created_at));
  return { conversation_id: id, open, calls };
}

function asks(open: Array<{ tool_name: string; input: unknown }>, tool: string): boolean {
  return open.some((row) => JSON.stringify(row.input).includes(`"${tool}"`));
}

function finalCard(row: { tool_name: string; input: unknown }): boolean {
  const intent = (row.input as { commit_intent?: { kind?: unknown } } | null)?.commit_intent;
  return row.tool_name === "ask_user_confirm" && intent?.kind === "save_workflow_draft";
}

function untilProbe(tail: ConverseMockStep[]): ConverseMockStep[] {
  const plan = cannedOpenMeteoBerlinPlan(weatherBase);
  const probe = plan.findIndex((step) => "tool" in step && step.tool === "probe_connector_draft");
  return [...plan.slice(0, probe + 1), ...tail];
}

function untilDryRun(tail: ConverseMockStep[]): ConverseMockStep[] {
  const plan = cannedOpenMeteoBerlinPlan(weatherBase);
  const dryRun = plan.findIndex((step) => "tool" in step && step.tool === "dry_run_workflow");
  return [...plan.slice(0, dryRun + 1), ...tail];
}

async function savedWorkflow() {
  const [row] = await srv.db
    .select({ id: workflows.id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, SLUG),
        isNull(workflows.deleted_at),
      ),
    );
  if (!row) throw new Error("no saved workflow");
  return row;
}

describe("preparation writes inside an open creation run without their own card", () => {
  test("saving the creation's own connector again without a credential", async () => {
    const who = await person();
    const c = await turn(
      who,
      untilProbe([
        {
          tool: "update_connector_draft",
          args: { name: "Open-Meteo Berlin forecast" },
        },
        { tool: "save_connector_draft", args: {} },
        { text: "The connector is saved." },
      ]),
    );
    expect(asks(c.open, "save_connector_draft")).toBe(false);
    expect(c.open).toHaveLength(0);
    const save = c.calls.filter((call) => call.tool === "save_connector_draft").at(-1);
    expect(JSON.stringify(save?.output)).not.toContain("policy_confirm_required");
    const [connector] = await srv.db
      .select({ display_name: connectors.display_name })
      .from(connectors)
      .where(
        and(
          eq(connectors.tenant_id, srv.tenantId),
          eq(connectors.slug, "open-meteo"),
          isNull(connectors.deleted_at),
        ),
      );
    expect(connector?.display_name).toBe("Open-Meteo Berlin forecast");
  }, 180_000);

  test("a held schedule of the new workflow is shown and turned on by the final card, and the audit names who confirmed and how", async () => {
    const who = await person();
    const c = await turn(who, untilDryRun([{ text: "Here is tomorrow's forecast." }]));
    expect(c.open).toHaveLength(1);
    const [card] = c.open;
    if (!card || !finalCard(card)) throw new Error("no final card");
    const workflow = await savedWorkflow();
    await createSchedule(srv.db, {
      tenant_id: srv.tenantId,
      workflow_id: workflow.id,
      cron: CRON,
      timezone: "Europe/Berlin",
      paused: true,
      creator: null,
    });

    const path = `/v1/conversations/${c.conversation_id}/workflow-reviews`;
    const first = await send(path, who.headers, { elicitation_id: card.id });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const suggested = first.body.suggested_actions as {
      grant: Record<string, unknown> | null;
      schedule: { cron: string; timezone: string } | null;
    };
    expect(suggested.schedule).toEqual({ cron: CRON, timezone: "Europe/Berlin" });
    if (!suggested.grant) throw new Error(`no suggested grant: ${JSON.stringify(first.body)}`);
    const prepared = await send(path, who.headers, {
      elicitation_id: card.id,
      activate: true,
      grant: { ...suggested.grant, valid_until: null, max_runs: null },
      schedule: suggested.schedule,
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
    const done = await send(`${path}/${prepared.body.receipt_id}/finalize`, who.headers, {
      expected_snapshot_digest: prepared.body.snapshot_digest,
      approval_source: "click",
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const [after] = await srv.db
      .select()
      .from(workflowsSchedules)
      .where(eq(workflowsSchedules.workflow_id, workflow.id));
    expect(after?.paused).toBe(false);
    expect(after?.cron).toBe(CRON);
    const [confirmed] = await srv.db
      .select({ actor_id: auditLog.actor_id, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, srv.tenantId),
          eq(auditLog.action, "workflow.review_completed"),
          eq(auditLog.resource_id, workflow.id),
        ),
      );
    expect(confirmed?.actor_id).toBe(who.user_id);
    expect(confirmed?.metadata).toMatchObject({
      approval_source: "click",
      conversation_id: c.conversation_id,
      schedule_id: after?.id,
    });
  }, 180_000);
});

describe("outside that boundary the card stays", () => {
  test("a connector save with an inline credential still asks", async () => {
    const who = await person();
    const c = await turn(
      who,
      untilProbe([
        {
          tool: "save_connector_draft",
          args: { credential: { mode: "bearer", token: "secret-value-from-a-form" } },
        },
        { text: "Waiting for your answer." },
      ]),
    );
    expect(asks(c.open, "save_connector_draft")).toBe(true);
  }, 180_000);
});
