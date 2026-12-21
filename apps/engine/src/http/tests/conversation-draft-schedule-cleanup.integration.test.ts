import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { loadDraft } from "../../conversations/draft.ts";
import { createConversation } from "../../conversations/service/index.ts";
import {
  createScheduleTool,
  updateScheduleTool,
} from "../../conversations/tools/engine-api/writes/schedules.ts";
import type { ToolContext } from "../../conversations/tools/index.ts";
import {
  auditLog,
  conversationElicitations,
  users,
  workflows,
  workflowsSchedules,
} from "../../db/schema/index.ts";
import { EngineClient } from "../../engine-client/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import {
  cannedOpenMeteoBerlinPlan,
  getMockProvider,
  resetMockProvider,
} from "../../llm/mock-provider.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { createSchedule } from "../../scheduler/repo.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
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
  srv = await createHttpTestServer("conversation-draft-schedule-cleanup");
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
  const label = `draft-schedule-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@draft-schedule.test.local`,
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

async function retireFixtures() {
  await srv.db.execute(
    sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${SLUG}`,
  );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = 'open-meteo'`,
  );
}

beforeEach(retireFixtures);

type Person = Awaited<ReturnType<typeof person>>;

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function openCreation() {
  const who = await person();
  const { conversation } = await createConversation(
    { tenant_id: srv.tenantId, actor_id: who.user_id },
    srv.db,
  );
  const plan = cannedOpenMeteoBerlinPlan(weatherBase);
  const dryRun = plan.findIndex((step) => "tool" in step && step.tool === "dry_run_workflow");
  getMockProvider().setConversePlan(conversation.id, [
    ...plan.slice(0, dryRun + 1),
    { text: "Here is tomorrow's forecast." },
  ]);
  const sent = await call("POST", `/v1/conversations/${conversation.id}/messages`, who.headers, {
    message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
  });
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  const [workflow] = await srv.db
    .select({ id: workflows.id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, SLUG),
        isNull(workflows.deleted_at),
      ),
    );
  const [card] = await srv.db
    .select({ id: conversationElicitations.id })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.conversation_id, conversation.id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  if (!workflow || !card) throw new Error("the creation left no draft and final card");
  return {
    who,
    conversation_id: conversation.id,
    workflow_id: workflow.id,
    elicitation_id: card.id,
  };
}

type Creation = Awaited<ReturnType<typeof openCreation>>;

async function toolContext(c: Creation): Promise<ToolContext> {
  const draft = await loadDraft(srv.tenantId, c.conversation_id, srv.db);
  return {
    db: srv.db,
    tenant_id: srv.tenantId,
    conversation_id: c.conversation_id,
    actor_id: c.who.user_id,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({
      tenant_id: srv.tenantId,
      actor_id: c.who.user_id,
      db: srv.db,
    }),
    getDraft: () => draft,
    setDraft: async () => {},
  };
}

async function scheduleFromChat(c: Creation) {
  const result = await createScheduleTool.execute(await toolContext(c), {
    workflow_id: c.workflow_id,
    cron: CRON,
    timezone: "Europe/Berlin",
  });
  expect(result).toMatchObject({ ok: true, data: { paused: true, held_until_final_card: true } });
  return (result.data as { id: string }).id;
}

const schedulesOf = (workflow_id: string) =>
  srv.db.select().from(workflowsSchedules).where(eq(workflowsSchedules.workflow_id, workflow_id));

const removalsOf = (schedule_id: string) =>
  srv.db
    .select({ actor_id: auditLog.actor_id, metadata: auditLog.metadata })
    .from(auditLog)
    .where(and(eq(auditLog.action, "schedule.deleted"), eq(auditLog.resource_id, schedule_id)));

const abandon = (c: Creation) =>
  call("POST", `/v1/conversations/${c.conversation_id}/cancel`, c.who.headers, {});

async function prepareConfirmation(c: Creation, who: Person = c.who) {
  const path = `/v1/conversations/${c.conversation_id}/workflow-reviews`;
  const first = await call("POST", path, who.headers, { elicitation_id: c.elicitation_id });
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  const suggested = first.body.suggested_actions as {
    grant: Record<string, unknown> | null;
    schedule: unknown;
  };
  expect(suggested.schedule).toEqual({ cron: CRON, timezone: "Europe/Berlin" });
  const prepared = await call("POST", path, who.headers, {
    elicitation_id: c.elicitation_id,
    activate: true,
    grant: { ...suggested.grant, valid_until: null, max_runs: null },
    schedule: suggested.schedule,
  });
  expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
  return (extra: Record<string, unknown> = {}) =>
    call("POST", `${path}/${prepared.body.receipt_id}/finalize`, who.headers, {
      expected_snapshot_digest: prepared.body.snapshot_digest,
      approval_source: "click",
      ...extra,
    });
}

describe("abandoning a workflow draft", () => {
  test("removes the schedule its chat prepared, once, and names who abandoned it", async () => {
    const c = await openCreation();
    const schedule_id = await scheduleFromChat(c);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
    expect(await removalsOf(schedule_id)).toEqual([
      {
        actor_id: c.who.user_id,
        metadata: expect.objectContaining({
          workflow_id: c.workflow_id,
          conversation_id: c.conversation_id,
          reason: "draft_abandoned",
        }),
      },
    ]);
  }, 180_000);

  test("still removes it after the same chat changed its time", async () => {
    const c = await openCreation();
    const id = await scheduleFromChat(c);
    const changed = await updateScheduleTool.execute(await toolContext(c), {
      id,
      cron: "30 8 * * *",
    });
    expect(changed.ok).toBe(true);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
  }, 180_000);

  test("by deleting the conversation removes it as well", async () => {
    const c = await openCreation();
    const schedule_id = await scheduleFromChat(c);
    const removed = await call("DELETE", `/v1/conversations/${c.conversation_id}`, c.who.headers);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
    expect(await removalsOf(schedule_id)).toHaveLength(1);
  }, 180_000);

  test("leaves no room for a late schedule from the same chat", async () => {
    const c = await openCreation();
    const context = await toolContext(c);
    expect((await abandon(c)).status).toBe(200);
    const late = await createScheduleTool.execute(context, {
      workflow_id: c.workflow_id,
      cron: CRON,
    });
    expect(late).toMatchObject({ ok: false, data: { error: "conversation_abandoned" } });
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
  }, 180_000);
});

describe("abandoning keeps a schedule that is not the draft's own", () => {
  test("once the workflow is confirmed", async () => {
    const c = await openCreation();
    await scheduleFromChat(c);
    const done = await (await prepareConfirmation(c))();
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toMatchObject([{ cron: CRON, paused: false }]);
  }, 180_000);

  test("once a person confirmed to save the workflow without turning it on", async () => {
    const c = await openCreation();
    await scheduleFromChat(c);
    const done = await (await prepareConfirmation(c))({ save_only: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toMatchObject([{ cron: CRON, paused: true }]);
  }, 180_000);

  test("when it was created outside the chat, even if the chat changed it later", async () => {
    const c = await openCreation();
    const outside = await createSchedule(srv.db, {
      tenant_id: srv.tenantId,
      workflow_id: c.workflow_id,
      cron: "15 6 * * *",
      paused: true,
      creator: null,
    });
    expect(await scheduleFromChat(c)).toBe(outside.row.id);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toMatchObject([{ id: outside.row.id }]);
  }, 180_000);

  test("when a person took it over outside the chat", async () => {
    const c = await openCreation();
    const id = await scheduleFromChat(c);
    const patched = await call("PUT", `/v1/schedules/${id}`, c.who.headers, {
      cron: "45 9 * * *",
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect((await abandon(c)).status).toBe(200);
    expect(await schedulesOf(c.workflow_id)).toMatchObject([{ id, cron: "45 9 * * *" }]);
  }, 180_000);
});

const waitsForLockOn = async (table: string) => {
  const { rows } = await srv.testDb.pool.query<{ waiting: number }>(
    "SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND strpos(query, $1) > 0",
    [`"${table}"`],
  );
  return (rows[0]?.waiting ?? 0) > 0;
};

async function inOrder<A, B>(
  schedule_id: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
) {
  const blocker = await srv.testDb.pool.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM workflows_schedules WHERE id = $1 FOR UPDATE", [
      schedule_id,
    ]);
    const leading = first();
    await waitFor(() => waitsForLockOn("workflows_schedules"), {
      label: "first writer holds",
      sleepMs: 10,
    });
    const trailing = second();
    await waitFor(() => waitsForLockOn("conversations"), {
      label: "second writer waits",
      sleepMs: 10,
    });
    await blocker.query("ROLLBACK");
    return await Promise.all([leading, trailing]);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
}

const currentVersionOf = async (workflow_id: string) => {
  const [workflow] = await srv.db
    .select({ current: workflows.current_version_id })
    .from(workflows)
    .where(eq(workflows.id, workflow_id));
  return workflow?.current ?? null;
};

describe("confirming and abandoning at the same time", () => {
  test("keeps the schedule when the confirmation comes first", async () => {
    const c = await openCreation();
    const schedule_id = await scheduleFromChat(c);
    const confirm = await prepareConfirmation(c);
    const [confirmed, abandoned] = await inOrder(
      schedule_id,
      () => confirm(),
      () => abandon(c),
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(abandoned.status, JSON.stringify(abandoned.body)).toBe(200);
    expect(await currentVersionOf(c.workflow_id)).not.toBeNull();
    expect(await schedulesOf(c.workflow_id)).toMatchObject([{ cron: CRON, paused: false }]);
  }, 180_000);

  test("removes the schedule and refuses the confirmation when abandoning comes first", async () => {
    const c = await openCreation();
    const schedule_id = await scheduleFromChat(c);
    const confirm = await prepareConfirmation(c);
    const [abandoned, confirmed] = await inOrder(
      schedule_id,
      () => abandon(c),
      () => confirm(),
    );
    expect(abandoned.status, JSON.stringify(abandoned.body)).toBe(200);
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(409);
    expect(await currentVersionOf(c.workflow_id)).toBeNull();
    expect(await schedulesOf(c.workflow_id)).toHaveLength(0);
  }, 180_000);
});
