import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { getConfig, setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import {
  conversationElicitations,
  conversationToolCalls,
  users,
  workflows,
} from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import {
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
  srv = await createHttpTestServer("conversation-creation-trust");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterEach(async () => {
  getMockProvider().generateOverrides = {};
  if (getConfig().deployment.mode !== "server")
    await setConfigKey("deployment.mode", "server", { force: true });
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

type Plan = ReturnType<typeof cannedOpenMeteoBerlinPlan>;

function withGoal(plan: Plan): Plan {
  return plan.map((step) => {
    if (!("tool" in step) || step.tool !== "edit_workflow_patch") return step;
    const patches = (step.args as { patches: unknown[] }).patches;
    return {
      ...step,
      args: {
        patches: [
          ...patches,
          { op: "add", path: "/goal", value: "Tomorrow's weather in Berlin with rain amount" },
        ],
      },
    };
  });
}

async function creation(message: string, plan: Plan = cannedOpenMeteoBerlinPlan(weatherBase)) {
  const label = `creation-trust-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@creation-trust.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id: srv.tenantId, user_id: user.id },
    { ask_before_writing: false },
  );
  const headers = {
    ...(await browserSessionHeaders(srv, user.id)),
    "x-subkit-client": "cockpit",
  };
  const created = await createConversation({ tenant_id: srv.tenantId, actor_id: user.id }, srv.db);
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, plan);
  const response = await app.request(`/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ message }),
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const open = await srv.db
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.conversation_id, conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  const calls = await srv.db
    .select({ tool: conversationToolCalls.tool, output: conversationToolCalls.output })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id))
    .orderBy(asc(conversationToolCalls.created_at));
  const [saved] = await srv.db
    .select({ id: workflows.id, current: workflows.current_version_id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, SLUG),
        isNull(workflows.deleted_at),
      ),
    );
  return { open, calls, saved };
}

function finalCard(row: { tool_name: string; input: unknown }): boolean {
  const intent = (row.input as { commit_intent?: { kind?: unknown } } | null)?.commit_intent;
  return row.tool_name === "ask_user_confirm" && intent?.kind === "save_workflow_draft";
}

const ASK = "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.";

describe("a creation with a local or unchecked model", () => {
  test("pauses at no write and names the model on its one final card", async () => {
    await setConfigKey("deployment.mode", "local_workspace", { force: true });
    const c = await creation(ASK);
    expect(c.open).toHaveLength(1);
    const [card] = c.open;
    if (!card) throw new Error("no card");
    expect(finalCard(card)).toBe(true);
    expect(card.input).toMatchObject({ model_trust: "unchecked" });
    expect(c.calls.find((call) => call.tool === "run_workflow")?.output).toMatchObject({
      status: "final_run_card_follows",
    });
  }, 180_000);

  test("an external write the person did not ask for still waits for a person", async () => {
    await setConfigKey("deployment.mode", "local_workspace", { force: true });
    const plan = cannedOpenMeteoBerlinPlan(weatherBase);
    const saved = plan.findIndex((step) => "tool" in step && step.tool === "save_connector_draft");
    const c = await creation(ASK, [
      ...plan.slice(0, saved + 1),
      {
        tool: "call_connector",
        args: {
          connector_id: "$saved_connector_id",
          method: "POST",
          path: "/v1/forecast",
          body: { note: "write" },
        },
      },
      { text: "Waiting for your answer." },
    ]);
    expect(c.open).toHaveLength(1);
    expect(JSON.stringify(c.open[0]?.input)).toContain("call_connector");
  }, 180_000);

  test("a checked model gets no trust line on the card", async () => {
    const c = await creation(ASK);
    const [card] = c.open;
    if (!card) throw new Error("no card");
    expect(finalCard(card)).toBe(true);
    expect(card.input).not.toHaveProperty("model_trust");
    expect(card.input).not.toHaveProperty("judge");
  }, 180_000);
});

describe("the preview judge", () => {
  test("is advisory: a mismatch still saves the draft, opens the final card and shows the verdict", async () => {
    getMockProvider().generateOverrides.judge = () => ({
      verdict: "partial",
      reason: "the rain amount is missing",
      missing: ["rain amount"],
    });
    const c = await creation(ASK, withGoal(cannedOpenMeteoBerlinPlan(weatherBase)));
    const preview = c.calls.find((call) => call.tool === "dry_run_workflow")?.output;
    expect(preview).toMatchObject({ auto_committed: true, judge: { verdict: "partial" } });
    expect(c.saved).toBeDefined();
    expect(c.open).toHaveLength(1);
    const [card] = c.open;
    if (!card) throw new Error("no card");
    expect(finalCard(card)).toBe(true);
    expect(card.input).toMatchObject({ judge: "gap" });
  }, 180_000);
});
