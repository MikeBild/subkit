import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import {
  connectors,
  conversationElicitations,
  conversationToolCalls,
  executions,
  workflows,
} from "../../db/schema/index.ts";
import {
  type ConverseMockStep,
  cannedOpenMeteoBerlinPlan,
  getMockProvider,
  resetMockProvider,
} from "../../llm/mock-provider.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
let weather: Server;
let weatherBase = "";
const received: Array<{ method: string; path: string }> = [];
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
  weather = createServer((req, res) => {
    received.push({ method: req.method ?? "", path: (req.url ?? "").split("?")[0] ?? "" });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(req.method === "GET" ? FORECAST : { stored: true }));
  });
  await new Promise<void>((resolve) => weather.listen(0, "127.0.0.1", () => resolve()));
  weatherBase = `http://127.0.0.1:${(weather.address() as AddressInfo).port}`;
  srv = await createHttpTestServer("conversation-promoted-connector-second-workflow");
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

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function creation(
  headers: Record<string, string>,
  message: string,
  plan: ConverseMockStep[],
) {
  const created = await createConversation(
    { tenant_id: srv.tenantId, actor_id: srv.userId },
    srv.db,
  );
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, plan);
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, headers, { message });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  return conversation_id;
}

async function pendingCards(conversation_id: string) {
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

async function toolCalls(conversation_id: string, tool: string) {
  const rows = await srv.db
    .select({
      tool: conversationToolCalls.tool,
      output: conversationToolCalls.output,
      outcome: conversationToolCalls.outcome,
    })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id))
    .orderBy(asc(conversationToolCalls.created_at));
  return rows.filter((row) => row.tool === tool);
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

async function workflowBySlug(slug: string) {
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
  if (!row) throw new Error(`workflow ${slug} missing`);
  return row;
}

function secondWorkflowPlan(connector_id: string): ConverseMockStep[] {
  const slug = "berlin-frost-alert";
  return [
    { tool: "list_connectors", args: {} },
    { tool: "switch_authoring_focus", args: { focus: "workflow" } },
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: "Berlin frost alert" },
          { op: "add", path: "/slug", value: slug },
          {
            op: "add",
            path: "/description",
            value: "Reads tomorrow's forecast for Berlin and posts a frost alert.",
          },
          {
            op: "add",
            path: "/steps/-",
            value: {
              kind: "request",
              id: "forecast",
              method: "GET",
              connector_id,
              path: "/v1/forecast",
              query: { latitude: 52.52, longitude: 13.41, forecast_days: 2 },
            },
          },
          {
            op: "add",
            path: "/steps/-",
            value: {
              kind: "request",
              id: "alert",
              method: "POST",
              connector_id,
              path: "/v1/alerts",
              body: { city: "Berlin", alert: "frost" },
            },
          },
        ],
      },
    },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: { input: {} } },
    { tool: "run_workflow", args: { workflow: slug, input: {} } },
    { text: "Here is the trial result for the frost alert." },
    { text: "Done." },
  ];
}

test("a second writing workflow on a connector promoted by the first final run passes its dry run", async () => {
  const headers = {
    ...(await browserSessionHeaders(srv, srv.userId)),
    "x-subkit-client": "cockpit",
  };

  const first = await creation(
    headers,
    "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
    cannedOpenMeteoBerlinPlan(weatherBase),
  );
  const [firstCard] = await pendingCards(first);
  if (!firstCard) throw new Error("no final-run card for the first workflow");
  const done = await clickMainAction(first, firstCard.id, headers);
  expect(done.status, JSON.stringify(done.body)).toBe(200);

  const [promoted] = await srv.db
    .select()
    .from(connectors)
    .where(and(eq(connectors.tenant_id, srv.tenantId), isNull(connectors.deleted_at)));
  if (!promoted) throw new Error("connector missing");
  expect(promoted.slug).toBe("open-meteo");
  expect(promoted.environment).toBe("prod");

  received.length = 0;
  const second = await creation(
    headers,
    "Build a workflow that posts a frost alert for Berlin from the Open-Meteo forecast.",
    secondWorkflowPlan(promoted.id),
  );

  const [dryRun] = await toolCalls(second, "dry_run_workflow");
  expect(dryRun?.outcome, JSON.stringify(dryRun?.output)).toBe("ok");
  expect(JSON.stringify(dryRun?.output)).not.toContain("connector_environment_mismatch");
  expect(received.filter((request) => request.method !== "GET")).toEqual([]);
  const alertTrace = (
    dryRun?.output as { step_trace?: Array<Record<string, unknown>> } | undefined
  )?.step_trace?.find((step) => step.step_id === "alert");
  expect(alertTrace?.status).toBe("succeeded");
  expect(alertTrace?.request_meta).toMatchObject({
    extras: { held: true },
    connector: { requested_environment: "dev", resolved_environment: "prod" },
  });
  const [secondCard, ...extraCards] = await pendingCards(second);
  expect(extraCards).toHaveLength(0);
  if (!secondCard) throw new Error("no final-run card for the second workflow");

  const secondDone = await clickMainAction(second, secondCard.id, headers);
  expect(secondDone.status, JSON.stringify(secondDone.body)).toBe(200);
  const secondWorkflow = await workflowBySlug("berlin-frost-alert");
  expect(secondWorkflow.lifecycle).toBe("active");
  const [secondRun] = await srv.db
    .select()
    .from(executions)
    .where(eq(executions.workflow_id, secondWorkflow.id));
  expect(secondRun?.execution_mode).toBe("prod");

  const firstWorkflow = await workflowBySlug("berlin-tomorrow-weather");
  const expectedWrites = [
    [firstWorkflow, "prod", 0],
    [firstWorkflow, "dev", 0],
    [secondWorkflow, "prod", 1],
    [secondWorkflow, "dev", 0],
  ] as const;
  for (const [workflow, environment, writes] of expectedWrites) {
    received.length = 0;
    const ran = await send(
      "/v1/executions",
      { ...headers, "x-subkit-environment": environment },
      { workflow_id: workflow.id, input: {} },
    );
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    expect(ran.body.status, `${workflow.slug} in ${environment}`).toBe("succeeded");
    expect(received.filter((request) => request.method === "GET")).toHaveLength(1);
    expect(received.filter((request) => request.method === "POST")).toHaveLength(writes);
  }
});
