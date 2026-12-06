import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq } from "drizzle-orm";
import {
  browserSessionCookie,
  signBrowserCsrf,
  signBrowserSession,
} from "../../auth/browser-session.ts";
import { sessions, workflows } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

const SLUG = "durableflow-open-issues";
const ISSUES = [
  { number: 7, title: "Retry a step after a crash", html_url: "https://github.test/7" },
  { number: 9, title: "Document the queue", html_url: "https://github.test/9" },
];

let ctx: JourneyCtx;
let github: Server;
let githubBase = "";
let connectorId = "";
let conversationId = "";
let cardId = "";
let browser: Record<string, string> = {};
const requests: string[] = [];

interface Card {
  id: string;
  state: string;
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

function firstTurnPlan(slug: string) {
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
            value: "Lists the open issues of skorfmann/durableflow every Monday.",
          },
          {
            op: "add",
            path: "/steps/-",
            value: {
              id: "list_issues",
              kind: "request",
              method: "GET",
              connector_id: connectorId,
              path: "/repos/skorfmann/durableflow/issues?state=open",
            },
          },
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

beforeAll(async () => {
  ctx = await createJourneyCtx("first-turn-customer-replay", {
    envOverrides: { MASTER_KEY: "fe".repeat(32) },
  });
  github = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(req.url?.startsWith("/repos/") ? ISSUES : { rate: { remaining: 59 } }));
  });
  await new Promise<void>((resolve) => github.listen(0, "127.0.0.1", () => resolve()));
  githubBase = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;
  const connector = await journeyFetch(ctx, "/v1/connectors", {
    method: "POST",
    body: JSON.stringify({
      name: "GitHub (public)",
      slug: "github-public",
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url: githubBase,
    }),
  });
  expect(connector.status).toBe(201);
  connectorId = ((await connector.json()) as { id: string }).id;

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
  if (github) await new Promise<void>((resolve) => github.close(() => resolve()));
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("the customer's first turn: describe, one card, one click, saved and running", () => {
  test("the first turn probes the public repository and ends with exactly one open card", async () => {
    conversationId = await newConversation();
    getMockProvider().setConversePlan(conversationId, firstTurnPlan(SLUG));
    const turn = await send(
      conversationId,
      "Erstelle einen Workflow, der jeden Montag die offenen Issues von skorfmann/durableflow auflistet",
    );
    expect([200, 202]).toContain(turn.status);
    expect(requests).toContain("GET /repos/skorfmann/durableflow/issues?state=open");
    const open = (await cards(conversationId)).filter((card) => card.state === "open");
    expect(open).toHaveLength(1);
    cardId = open[0]?.id ?? "";
  });

  test("one click saves, switches on the Monday schedule and the workflow runs", async () => {
    const now = await databaseNow(ctx.db);
    const prepared = await fetch(
      `${ctx.baseUrl}/v1/conversations/${conversationId}/workflow-reviews`,
      {
        method: "POST",
        headers: browser,
        body: JSON.stringify({
          elicitation_id: cardId,
          activate: true,
          grant: {
            environment: "dev",
            valid_from: new Date(now.getTime() - 60_000).toISOString(),
            valid_until: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
            max_runs: 10,
          },
          schedule: { cron: "0 8 * * 1", timezone: "Europe/Berlin" },
        }),
      },
    );
    const review = (await prepared.json()) as Record<string, unknown>;
    expect(prepared.status, JSON.stringify(review)).toBe(201);
    const finalized = await fetch(
      `${ctx.baseUrl}/v1/conversations/${conversationId}/workflow-reviews/${review.receipt_id}/finalize`,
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
      .where(and(eq(workflows.tenant_id, ctx.tenantId), eq(workflows.slug, SLUG)));
    expect(row?.current).toBeTruthy();
    const listed = await journeyFetch(ctx, "/v1/workflows?limit=50");
    expect(JSON.stringify(await listed.json())).toContain(SLUG);
    const schedules = await journeyFetch(ctx, `/v1/schedules?workflow_id=${row?.id}`);
    expect(JSON.stringify(await schedules.json())).toContain("0 8 * * 1");

    const authority = String(
      (done.authority as { id?: string } | undefined)?.id ?? done.execution_authority_id ?? "",
    );
    const run = await journeyFetch(ctx, "/v1/executions", {
      method: "POST",
      body: JSON.stringify({
        source: "saved",
        workflow_id: row?.id,
        ...(authority ? { execution_authority_id: authority } : {}),
        idempotency_key: "first-turn-run",
        input: {},
      }),
    });
    const started = (await run.json()) as { status?: string; execution_id?: string };
    expect(run.status, JSON.stringify(started)).toBe(200);
    expect(started.status).toBe("succeeded");
    const steps = await journeyFetch(ctx, `/v1/executions/${started.execution_id}/steps`);
    expect(JSON.stringify(await steps.json())).toContain("Retry a step after a crash");
  });

  test("a typed “ja, speichern” names the one open card and its answer", async () => {
    const id = await newConversation();
    getMockProvider().setConversePlan(id, firstTurnPlan(`${SLUG}-typed`));
    expect([200, 202]).toContain(
      (
        await send(
          id,
          "Erstelle einen Workflow, der die offenen Issues von skorfmann/durableflow auflistet",
        )
      ).status,
    );
    const [open] = (await cards(id)).filter((card) => card.state === "open");
    if (!open) throw new Error("no open card after the first turn");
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
});
