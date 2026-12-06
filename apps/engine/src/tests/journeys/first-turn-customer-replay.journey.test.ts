import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq } from "drizzle-orm";
import {
  browserSessionCookie,
  signBrowserCsrf,
  signBrowserSession,
} from "../../auth/browser-session.ts";
import { conversations, sessions, tasks, workflows } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { registerTaskRunTurnHandler } from "../../queue/handlers/task-run-turn.ts";
import { TASK_RUN_TURN_QUEUE } from "../../queue/queues.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { waitForJson } from "../../test-helpers/determinism/wait.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

const SLUG = "durableflow-open-issues";
const ISSUES = [
  { number: 7, title: "Retry a step after a crash", html_url: "https://github.test/7" },
  { number: 9, title: "Document the queue", html_url: "https://github.test/9" },
];
const INVOICES = [{ id: "m-1", subject: "Rechnung 2026-117", attachment: "rechnung-117.pdf" }];

let ctx: JourneyCtx;
let stub: Server;
let stubBase = "";
let githubId = "";
let gmailId = "";
let driveId = "";
let conversationId = "";
let cardId = "";
let browser: Record<string, string> = {};
const requests: string[] = [];

interface Card {
  id: string;
  state: string;
}

interface Step {
  id: string;
  kind: "request";
  method: "GET" | "POST";
  connector_id: string;
  path: string;
  body?: unknown;
}

async function cards(id: string): Promise<Card[]> {
  const res = await journeyFetch(ctx, `/v1/conversations/${id}/cards`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { cards: Card[] }).cards;
}

function send(id: string, message: string) {
  return journeyFetch(ctx, `/v1/conversations/${id}/messages`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

async function newConversation(): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { conversation: { id: string } }).conversation.id;
}

function issueSteps(): Step[] {
  return [
    {
      id: "list_issues",
      kind: "request",
      method: "GET",
      connector_id: githubId,
      path: "/repos/skorfmann/durableflow/issues?state=open",
    },
  ];
}

function firstTurnPlan(slug: string, steps: Step[] = issueSteps(), description?: string) {
  return [
    {
      tool: "edit_workflow_patch",
      args: {
        patches: [
          { op: "replace", path: "/name", value: slug },
          { op: "add", path: "/slug", value: slug },
          {
            op: "add",
            path: "/description",
            value: description ?? "Lists the open issues of skorfmann/durableflow every Monday.",
          },
          ...steps.map((value) => ({ op: "add", path: "/steps/-", value })),
        ],
      },
    },
    { tool: "inspect_workflow_draft", args: {} },
    { tool: "validate_draft", args: {} },
    { tool: "dry_run_workflow", args: { input: {} } },
    { tool: "save_workflow_draft", args: {} },
    { text: "Hier ist der Workflow mit dem Ergebnis des Probelaufs." },
  ];
}

async function firstTurn(id: string, message: string, plan: unknown[]): Promise<Card> {
  getMockProvider().setConversePlan(id, plan as never);
  const turn = await send(id, message);
  expect([200, 202]).toContain(turn.status);
  const open = (await cards(id)).filter((card) => card.state === "open");
  expect(open).toHaveLength(1);
  if (!open[0]) throw new Error("no open card after the first turn");
  return open[0];
}

async function oneClick(id: string, elicitationId: string, slug: string, cron: string) {
  const now = await databaseNow(ctx.db);
  const prepared = await fetch(`${ctx.baseUrl}/v1/conversations/${id}/workflow-reviews`, {
    method: "POST",
    headers: browser,
    body: JSON.stringify({
      elicitation_id: elicitationId,
      activate: true,
      grant: {
        environment: "dev",
        valid_from: new Date(now.getTime() - 60_000).toISOString(),
        valid_until: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
        max_runs: 10,
      },
      schedule: { cron, timezone: "Europe/Berlin" },
    }),
  });
  const review = (await prepared.json()) as Record<string, unknown>;
  expect(prepared.status, JSON.stringify(review)).toBe(201);
  const finalized = await fetch(
    `${ctx.baseUrl}/v1/conversations/${id}/workflow-reviews/${review.receipt_id}/finalize`,
    {
      method: "POST",
      headers: browser,
      body: JSON.stringify({ expected_snapshot_digest: review.snapshot_digest }),
    },
  );
  const done = (await finalized.json()) as Record<string, unknown>;
  expect(finalized.status, JSON.stringify(done)).toBe(200);
  const [row] = await ctx.db
    .select({ id: workflows.id, current: workflows.current_version_id })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, ctx.tenantId), eq(workflows.slug, slug)));
  expect(row?.current).toBeTruthy();
  const schedules = await journeyFetch(ctx, `/v1/schedules?workflow_id=${row?.id}`);
  expect(JSON.stringify(await schedules.json())).toContain(cron);
  const authority = String(
    (done.authority as { id?: string } | undefined)?.id ?? done.execution_authority_id ?? "",
  );
  return { workflowId: row?.id ?? "", authority };
}

async function runNow(workflowId: string, authority: string, key: string) {
  const run = await journeyFetch(ctx, "/v1/executions", {
    method: "POST",
    body: JSON.stringify({
      source: "saved",
      workflow_id: workflowId,
      ...(authority ? { execution_authority_id: authority } : {}),
      idempotency_key: key,
      input: {},
    }),
  });
  const started = (await run.json()) as { status?: string; execution_id?: string };
  expect(run.status, JSON.stringify(started)).toBe(200);
  expect(started.status).toBe("succeeded");
  const steps = await journeyFetch(ctx, `/v1/executions/${started.execution_id}/steps`);
  return JSON.stringify(await steps.json());
}

async function connector(name: string, slug: string, base_url: string): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/connectors", {
    method: "POST",
    body: JSON.stringify({
      name,
      slug,
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url,
    }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

beforeAll(async () => {
  ctx = await createJourneyCtx("first-turn-customer-replay", {
    envOverrides: { MASTER_KEY: "fe".repeat(32) },
  });
  stub = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push(`${req.method} ${req.url}${body ? ` ${body}` : ""}`);
      res.setHeader("content-type", "application/json");
      const url = req.url ?? "";
      res.end(
        JSON.stringify(
          url.startsWith("/repos/")
            ? ISSUES
            : url.startsWith("/gmail/")
              ? { messages: INVOICES }
              : url.startsWith("/drive/")
                ? { id: `file-${requests.length}`, stored: true }
                : { rate: { remaining: 59 } },
        ),
      );
    });
  });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", () => resolve()));
  stubBase = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  githubId = await connector("GitHub (public)", "github-public", stubBase);
  gmailId = await connector("Gmail", "gmail-test", `${stubBase}/gmail`);
  driveId = await connector("Google Drive", "drive-test", `${stubBase}/drive`);

  const now = await databaseNow(ctx.db);
  const [session] = await ctx.db
    .insert(sessions)
    .values({
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      expires_at: new Date(now.getTime() + 3_600_000),
      absolute_expires_at: new Date(now.getTime() + 3_600_000),
    })
    .returning();
  if (!session) throw new Error("missing browser session fixture");
  const payload = { tenant_id: ctx.tenantId, user_id: ctx.userId, session_id: session.id };
  browser = {
    cookie: browserSessionCookie(await signBrowserSession(payload)),
    "x-subkit-csrf": await signBrowserCsrf(payload),
    "content-type": "application/json",
  };
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (stub) await new Promise<void>((resolve) => stub.close(() => resolve()));
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("the customer's first turn: describe, one card, one click, saved and running", () => {
  test("the customer's own words open workflow building and end with one card (DE)", async () => {
    conversationId = await newConversation();
    const card = await firstTurn(
      conversationId,
      "Zeig mir jeden Montag die offenen Issues von skorfmann/durableflow",
      firstTurnPlan(SLUG),
    );
    expect(requests).toContain("GET /repos/skorfmann/durableflow/issues?state=open");
    cardId = card.id;
  });

  test("the same request in English also ends with one card (EN)", async () => {
    const id = await newConversation();
    await firstTurn(
      id,
      "Show me the open issues of skorfmann/durableflow every Monday",
      firstTurnPlan(`${SLUG}-en`),
    );
  });

  test("a call to a workflow tool outside the tool set opens workflow building and is retried", async () => {
    const id = await newConversation();
    const plan = firstTurnPlan(`${SLUG}-retry`);
    await firstTurn(
      id,
      "Kannst du die offenen Issues von skorfmann/durableflow im Blick behalten",
      [plan[0], ...plan],
    );
  });

  test("one click saves, switches on the Monday schedule and the workflow runs", async () => {
    const { workflowId, authority } = await oneClick(conversationId, cardId, SLUG, "0 8 * * 1");
    const listed = await journeyFetch(ctx, "/v1/workflows?limit=50");
    expect(JSON.stringify(await listed.json())).toContain(SLUG);
    expect(await runNow(workflowId, authority, "first-turn-run")).toContain(
      "Retry a step after a crash",
    );
  });

  test("a typed “ja, speichern” names the one open card and its answer", async () => {
    const id = await newConversation();
    const open = await firstTurn(
      id,
      "Zeig mir die offenen Issues von skorfmann/durableflow jeden Montag",
      firstTurnPlan(`${SLUG}-typed`),
    );
    const typed = await send(id, "ja, speichern");
    expect(typed.status).toBe(409);
    const blocked = (await typed.json()) as {
      code: string;
      details?: { pending_elicitation?: { id?: string }; typed_answer?: unknown };
    };
    expect(blocked.code).toBe("pending_elicitation_blocked");
    expect(blocked.details?.pending_elicitation?.id).toBe(open.id);
    expect(blocked.details?.typed_answer).toBeTruthy();
  });

  test("Gmail invoices to Drive every day: one card, one click, the run files the invoice", async () => {
    const slug = "gmail-invoices-to-drive";
    const id = await newConversation();
    const card = await firstTurn(
      id,
      "Leg mir täglich die Rechnungen aus Gmail in Google Drive ab",
      firstTurnPlan(
        slug,
        [
          {
            id: "find_invoices",
            kind: "request",
            method: "GET",
            connector_id: gmailId,
            path: "/messages?q=Rechnung",
          },
          {
            id: "file_invoice",
            kind: "request",
            method: "POST",
            connector_id: driveId,
            path: "/files",
            body: { name: "rechnung-117.pdf", folder: "Rechnungen" },
          },
        ],
        "Files the invoices from Gmail to Google Drive every day.",
      ),
    );
    expect(requests).toContain("GET /gmail/messages?q=Rechnung");
    expect(requests.some((line) => line.startsWith("POST /drive/files"))).toBe(false);
    const { workflowId, authority } = await oneClick(id, card.id, slug, "0 7 * * *");
    await runNow(workflowId, authority, "gmail-invoices-run");
    expect(requests.filter((line) => line.startsWith("POST /drive/files"))).toHaveLength(1);
  });

  test("a daily agent described in the chat is saved as a task and its first run hands over a result", async () => {
    const id = await newConversation();
    const goal = "Summarize the open invoices every morning";
    const summary = "Three invoices are open, 1.240 € in total.";
    getMockProvider().setConversePlan(id, [
      {
        tool: "save_task",
        args: {
          name: "Morning invoice summary",
          goal,
          done_when: "The summary is written",
          schedule_cron: "0 7 * * *",
          environment: "dev",
          plan: {
            title: "Morning invoice summary",
            goal,
            steps: [
              {
                id: "summary",
                label: "Write the summary",
                criterion: { kind: "assessment", description: "Summary is written", result: null },
                depends_on: [],
                evidence_ids: [],
                note: null,
                progress: "open",
                next_action: null,
              },
            ],
            cancelled: false,
            completion_step_id: null,
          },
        },
      },
      { text: "Die Aufgabe ist angelegt, sie startet jeden Morgen um 7 Uhr." },
    ]);
    const turn = await send(
      id,
      "Leg mir eine Aufgabe an, die mir jeden Morgen die offenen Rechnungen zusammenfasst",
    );
    const asked = (await turn.json()) as { status?: string; pending_elicitation_id?: string };
    expect(asked.status).toBe("awaiting_input");
    getMockProvider().setConversePlan(id, [{ text: "Die Aufgabe ist angelegt." }]);
    const approved = await journeyFetch(
      ctx,
      `/v1/conversations/${id}/elicitations/${asked.pending_elicitation_id}/respond`,
      { method: "POST", body: JSON.stringify({ output: { confirmed: true } }) },
    );
    expect(approved.status).toBe(200);
    const [task] = await ctx.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.tenant_id, ctx.tenantId), eq(tasks.name, "Morning invoice summary")));
    expect(task?.id).toBeTruthy();

    await ctx.boss.offWork(TASK_RUN_TURN_QUEUE);
    const started = await journeyFetch(ctx, `/v1/tasks/${task?.id}/runs`, { method: "POST" });
    const run = (await started.json()) as { id: string; conversation_id: string };
    expect(started.status, JSON.stringify(run)).toBe(201);
    const [row] = await ctx.db
      .select({ playbook: conversations.playbook, revision: conversations.playbook_revision })
      .from(conversations)
      .where(
        and(eq(conversations.tenant_id, ctx.tenantId), eq(conversations.id, run.conversation_id)),
      );
    const plan = (row?.playbook as { plan?: { steps: Array<Record<string, unknown>> } } | null)
      ?.plan;
    getMockProvider().setConversePlan(run.conversation_id, [
      {
        tool: "update_playbook",
        args: {
          expected_revision: row?.revision ?? 1,
          plan: {
            ...plan,
            steps: (plan?.steps ?? []).map((step) => ({
              ...step,
              progress: "waiting_for_input",
              criterion: { ...(step.criterion as object), result: summary },
            })),
          },
        },
      },
      { text: summary },
    ]);
    await registerTaskRunTurnHandler({ boss: ctx.boss, db: ctx.db });
    const settled = await waitForJson<Record<string, unknown>>(
      () => journeyFetch(ctx, `/v1/task-runs/${run.id}`),
      (current) => current.state !== "running",
      { tries: 2_000, label: "daily agent run" },
    );
    expect(settled.state, JSON.stringify(settled)).toBe("result_ready");
  });
});
