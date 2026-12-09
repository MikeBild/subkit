import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq, isNull } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { conversationToolCalls, conversationTurns, users } from "../../db/schema/index.ts";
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

type ToolPart = { toolCallId: string };
type Group = { kind: string; tool?: ToolPart; tools?: readonly ToolPart[] };
interface CockpitChat {
  groupMessageParts(parts: readonly unknown[]): Group[];
  stepWasStopped(tool: ToolPart): boolean;
  summarizeSteps(tools: readonly ToolPart[]): {
    running: number;
    problems: number;
    stopped: number;
  };
  translate(locale: "de", key: "chat.steps.stopped"): string;
}

async function cockpitChat(): Promise<CockpitChat> {
  const load = (path: string) => import(`../../../../cockpit/src/${path}`);
  const [steps, transcript, i18n] = await Promise.all([
    load("features/chat/model/steps.ts"),
    load("features/chat/model/transcript.ts"),
    load("lib/i18n.ts"),
  ]);
  return {
    groupMessageParts: transcript.groupMessageParts,
    stepWasStopped: steps.stepWasStopped,
    summarizeSteps: steps.summarizeSteps,
    translate: i18n.translate,
  };
}

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
let weather: Server;
let weatherBase = "";
let answerFirst = Number.POSITIVE_INFINITY;
const parked: Array<() => void> = [];
const originalProvider = testEnv.LLM_PROVIDER;
const originalMasterKey = testEnv.MASTER_KEY;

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
    const answer = () => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(FORECAST));
    };
    if (answerFirst > 0) {
      answerFirst -= 1;
      answer();
    } else parked.push(answer);
  });
  await new Promise<void>((resolve) => weather.listen(0, "127.0.0.1", () => resolve()));
  weatherBase = `http://127.0.0.1:${(weather.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-stop-mid-tool");
  await setConfigKey("server.public_base_url", srv.baseUrl, { force: true });
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  for (const answer of parked.splice(0)) answer();
  if (weather) await new Promise<void>((resolve) => weather.close(() => resolve()));
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

function untilDryRun(): ConverseMockStep[] {
  const plan = cannedOpenMeteoBerlinPlan(weatherBase);
  const dryRun = plan.findIndex((step) => "tool" in step && step.tool === "dry_run_workflow");
  return [...plan.slice(0, dryRun + 1), { text: "The trial run worked." }];
}

async function person() {
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: "stop-mid-tool@stop.test.local",
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id: srv.tenantId, user_id: user.id },
    { ask_before_writing: true },
  );
  return {
    user_id: user.id,
    headers: { ...(await browserSessionHeaders(srv, user.id)), "x-subkit-client": "cockpit" },
  };
}

async function openDryRun(conversation_id: string) {
  for (let attempt = 0; attempt < 1200; attempt += 1) {
    const [row] = await srv.db
      .select({ id: conversationToolCalls.id })
      .from(conversationToolCalls)
      .where(
        and(
          eq(conversationToolCalls.conversation_id, conversation_id),
          eq(conversationToolCalls.tool, "dry_run_workflow"),
          isNull(conversationToolCalls.output),
        ),
      );
    if (row && parked.length > 0) return row.id;
    await Bun.sleep(50);
  }
  throw new Error("the dry run never reached the weather service");
}

test("stopping a turn while a tool call is in flight leaves that step stopped, not running", async () => {
  const who = await person();
  const created = await createConversation(
    { tenant_id: srv.tenantId, actor_id: who.user_id },
    srv.db,
  );
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, untilDryRun());
  answerFirst = 1;
  const turn = app.request(`/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    headers: who.headers,
    body: JSON.stringify({
      message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
    }),
  });
  const inFlight = await openDryRun(conversation_id);
  const cancelled = await app.request(`/v1/conversations/${conversation_id}/cancel`, {
    method: "POST",
    headers: who.headers,
  });
  expect(cancelled.status).toBeLessThan(300);
  await turn;
  answerFirst = Number.POSITIVE_INFINITY;
  for (const answer of parked.splice(0)) answer();
  await Bun.sleep(500);

  const [state] = await srv.db
    .select({ state: conversationTurns.state })
    .from(conversationTurns)
    .where(eq(conversationTurns.conversation_id, conversation_id));
  expect(state?.state).toBe("cancelled");

  const response = await app.request(`/v1/conversations/${conversation_id}`, {
    headers: who.headers,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { messages: Array<{ parts: unknown[] }> };
  const { groupMessageParts, stepWasStopped, summarizeSteps, translate } = await cockpitChat();
  const tools = body.messages
    .flatMap((message) => groupMessageParts(message.parts))
    .flatMap((group) => (group.tool ? [group.tool] : (group.tools ?? [])));
  const stopped = tools.find((tool) => tool.toolCallId === inFlight);
  expect(stopped).toBeDefined();
  expect(stopped && stepWasStopped(stopped)).toBe(true);
  const summary = summarizeSteps(tools);
  expect(summary.running).toBe(0);
  expect(summary.problems).toBe(0);
  expect(summary.stopped).toBeGreaterThanOrEqual(1);
  expect(translate("de", "chat.steps.stopped")).toBe("gestoppt");
}, 180_000);
