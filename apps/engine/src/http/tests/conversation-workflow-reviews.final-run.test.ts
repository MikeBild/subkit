import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import {
  createEmptyDraftDocument,
  withLatestPreview,
  withWorkflowInspection,
} from "../../conversations/authoring-state/index.ts";
import { appendSnapshot } from "../../conversations/draft.ts";
import {
  auditLog,
  connectors,
  conversationElicitations,
  conversations,
  executions,
  mcpTasks,
  workflowExecutionAuthorities,
  workflows,
} from "../../db/schema/index.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  srv = await createHttpTestServer("conversation-workflow-reviews-final-run");
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
});

afterAll(async () => {
  await disposeBoss(boss);
  await srv?.cleanup();
});

type Body = Record<string, unknown>;

interface Receipt {
  receipt_id: string;
  snapshot_digest: string;
  run_input_available: boolean;
  suggested_actions: {
    grant: { environment: string; valid_from: string; valid_until?: string | null } | null;
  };
  approval: { required: boolean; reason: string };
  result: {
    workflow_id: string;
    authority_id: string | null;
    activated: boolean;
    approval_source: string | null;
    run: { state: string; execution_id: string | null } | null;
  } | null;
}

const DRY_RUN_INPUT = { day: "tomorrow", city: "Berlin" };

const TRANSFORM_STEPS: Array<Record<string, unknown>> = [
  { id: "result", kind: "transform", expression: "return { ok: true };" },
];

async function openFinalRunCard(
  slug: string,
  input: unknown = DRY_RUN_INPUT,
  steps: Array<Record<string, unknown>> = TRANSFORM_STEPS,
  findings: Array<{ target_url: string; message: string }> = [],
  displayed = true,
) {
  const [conversation] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, owner_id: srv.userId, status: "awaiting_input" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("conversation fixture missing");
  await appendSnapshot(
    srv.tenantId,
    conversation.id,
    withLatestPreview(
      withWorkflowInspection({
        ...createEmptyDraftDocument("workflow_authoring"),
        session: { scrape_findings: findings },
        workflow: {
          name: slug,
          slug,
          steps,
        },
      }),
      {
        ok: true,
        summary: "dry run passed",
        ...(input === null ? {} : { input }),
      },
    ),
    srv.db,
  );
  const [elicitation] = await srv.db
    .insert(conversationElicitations)
    .values({
      tenant_id: srv.tenantId,
      conversation_id: conversation.id,
      tool_name: "ask_user_confirm",
      summary: "Save and run",
      input: {
        question: "Save and run?",
        commit_intent: { kind: "save_workflow_draft" },
        ...(displayed ? { scrape_findings: findings } : {}),
      },
      status: "pending",
    })
    .returning({ id: conversationElicitations.id });
  if (!elicitation) throw new Error("elicitation fixture missing");
  return { conversationId: conversation.id, elicitationId: elicitation.id };
}

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Body };
}

async function prepareTurnOn(
  headers: Record<string, string>,
  card: { conversationId: string; elicitationId: string },
): Promise<Receipt> {
  const path = `/v1/conversations/${card.conversationId}/workflow-reviews`;
  const first = await send(path, headers, { elicitation_id: card.elicitationId });
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  const grant = (first.body as unknown as Receipt).suggested_actions.grant;
  if (!grant) throw new Error("no suggested grant");
  const prepared = await send(path, headers, {
    elicitation_id: card.elicitationId,
    activate: true,
    grant: { ...grant, valid_until: null, max_runs: null },
    schedule: null,
  });
  expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
  return prepared.body as unknown as Receipt;
}

function finalize(
  headers: Record<string, string>,
  conversationId: string,
  receipt: Receipt,
  extra: Body,
) {
  return send(
    `/v1/conversations/${conversationId}/workflow-reviews/${receipt.receipt_id}/finalize`,
    headers,
    { expected_snapshot_digest: receipt.snapshot_digest, ...extra },
  );
}

async function effectsOf(workflow_id: string, conversation_id: string) {
  const [authorities, runs, resumes, workflow] = await Promise.all([
    srv.db
      .select()
      .from(workflowExecutionAuthorities)
      .where(eq(workflowExecutionAuthorities.workflow_id, workflow_id)),
    srv.db.select().from(executions).where(eq(executions.workflow_id, workflow_id)),
    srv.db
      .select()
      .from(mcpTasks)
      .where(
        and(
          eq(mcpTasks.conversation_id, conversation_id),
          eq(mcpTasks.kind, "respond_elicitation"),
        ),
      ),
    srv.db.select().from(workflows).where(eq(workflows.id, workflow_id)),
  ]);
  return { authorities, runs, resumes, workflow: workflow[0] };
}

async function auditRows(action: string, key: string, value: string) {
  const rows = await srv.db
    .select({ metadata: auditLog.metadata, resource_id: auditLog.resource_id })
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, srv.tenantId), eq(auditLog.action, action)));
  return rows.filter((row) => (row.metadata as Record<string, unknown>)[key] === value);
}

test("one click after the dry run saves, turns on in production, runs and resumes the turn", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard("berlin-weather");
  const receipt = await prepareTurnOn(headers, card);
  expect(receipt.suggested_actions.grant?.environment).toBe("prod");
  expect(receipt.run_input_available).toBe(true);
  expect(receipt.approval).toEqual({ required: true, reason: "read_only" });

  const done = await finalize(headers, card.conversationId, receipt, {
    start_run: true,
    approval_source: "click",
  });

  expect(done.status, JSON.stringify(done.body)).toBe(200);
  const result = (done.body as unknown as Receipt).result;
  if (!result) throw new Error("no result");
  expect(result).toMatchObject({ activated: true, approval_source: "click" });
  expect(result.run?.state).toBe("queued");
  const effects = await effectsOf(result.workflow_id, card.conversationId);
  expect(effects.workflow?.lifecycle).toBe("active");
  expect(effects.authorities).toHaveLength(1);
  expect(effects.authorities[0]?.execution_environment).toBe("prod");
  expect(effects.authorities[0]?.valid_until).toBeNull();
  expect(effects.authorities[0]?.max_runs).toBeNull();
  expect(effects.runs).toHaveLength(1);
  expect(effects.runs[0]?.id).toBe(result.run?.execution_id ?? "");
  expect(effects.runs[0]?.execution_mode).toBe("prod");
  expect(effects.runs[0]?.workflow_version_id).toBe(effects.workflow?.current_version_id ?? "");
  expect(effects.resumes).toHaveLength(1);
  const [completed] = await auditRows(
    "workflow.review_completed",
    "conversation_id",
    card.conversationId,
  );
  expect(completed?.metadata).toMatchObject({
    environment: "prod",
    workflow_version_id: effects.workflow?.current_version_id,
    approval_source: "click",
    run_requested: true,
  });
  const granted = await auditRows(
    "workflow.authority_granted",
    "conversation_id",
    card.conversationId,
  );
  expect(granted).toHaveLength(1);
});

test("a double click on save and run now has one effect", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard("berlin-weather-twice");
  const receipt = await prepareTurnOn(headers, card);

  const clicks = await Promise.all([
    finalize(headers, card.conversationId, receipt, { start_run: true }),
    finalize(headers, card.conversationId, receipt, { start_run: true }),
  ]);

  expect(clicks.map((click) => click.status)).toEqual([200, 200]);
  const result = (clicks[0]?.body as unknown as Receipt | undefined)?.result;
  if (!result) throw new Error("no result");
  const effects = await effectsOf(result.workflow_id, card.conversationId);
  expect(effects.authorities).toHaveLength(1);
  expect(effects.runs).toHaveLength(1);
  expect(effects.resumes).toHaveLength(1);
  expect(
    await auditRows("workflow.review_completed", "conversation_id", card.conversationId),
  ).toHaveLength(1);
});

test("a typed confirmation is recorded as typed", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard("berlin-weather-typed");
  const receipt = await prepareTurnOn(headers, card);

  const done = await finalize(headers, card.conversationId, receipt, {
    approval_source: "typed",
  });

  expect(done.status, JSON.stringify(done.body)).toBe(200);
  expect((done.body as unknown as Receipt).result?.approval_source).toBe("typed");
  const [completed] = await auditRows(
    "workflow.review_completed",
    "conversation_id",
    card.conversationId,
  );
  expect(completed?.metadata).toMatchObject({ approval_source: "typed", run_requested: false });
});

test("run now without a dry-run input is refused before anything is saved", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard("berlin-weather-no-input", null);
  const receipt = await prepareTurnOn(headers, card);
  expect(receipt.run_input_available).toBe(false);

  const refused = await finalize(headers, card.conversationId, receipt, { start_run: true });

  expect(refused.status).toBe(422);
  expect(refused.body.code).toBe("run_input_unavailable");
  const saved = await srv.db
    .select({ id: workflows.id })
    .from(workflows)
    .where(
      and(eq(workflows.tenant_id, srv.tenantId), eq(workflows.slug, "berlin-weather-no-input")),
    );
  expect(saved).toHaveLength(0);
});

test("a public test-only connector moves to production with the final run instead of blocking it", async () => {
  const [connector] = await srv.db
    .insert(connectors)
    .values({
      tenant_id: srv.tenantId,
      slug: "open-meteo-test-only",
      display_name: "Open-Meteo",
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url: "https://api.open-meteo.com",
    })
    .returning({ id: connectors.id });
  if (!connector) throw new Error("connector fixture missing");
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard("berlin-weather-test-only", DRY_RUN_INPUT, [
    {
      id: "forecast",
      kind: "request",
      connector_id: connector.id,
      method: "GET",
      path: "/v1/forecast",
    },
  ]);

  const prepared = await send(
    `/v1/conversations/${card.conversationId}/workflow-reviews`,
    headers,
    {
      elicitation_id: card.elicitationId,
    },
  );

  expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
  const receipt = prepared.body as unknown as Receipt & {
    environment_blocks: Array<{ environment: string; code: string; connector_name: string | null }>;
    public_connectors_to_promote: Array<{ connector_id: string; display_name: string }>;
  };
  expect(receipt.suggested_actions.grant?.environment).toBe("prod");
  expect(receipt.environment_blocks).toEqual([]);
  expect(receipt.public_connectors_to_promote).toEqual([
    expect.objectContaining({ connector_id: connector.id, display_name: "Open-Meteo" }),
  ]);
});

const SCRAPE_FINDINGS = [
  { target_url: "https://example.com/cars", message: "Cannot verify robots.txt." },
];

test("AC-5: a final card that did not display yellow findings cannot turn on the workflow", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard(
    "yellow-hidden",
    DRY_RUN_INPUT,
    TRANSFORM_STEPS,
    SCRAPE_FINDINGS,
    false,
  );
  const receipt = await prepareTurnOn(headers, card);
  const done = await finalize(headers, card.conversationId, receipt, { start_run: true });
  expect(done.status).toBe(409);
  expect(JSON.stringify(done.body)).toContain("scrape_acknowledgment_required");
  expect(
    await auditRows("workflow.review_completed", "conversation_id", card.conversationId),
  ).toHaveLength(0);
});

test("AC-5: explicit final-card approval audits the displayed yellow findings", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openFinalRunCard(
    "yellow-acknowledged",
    DRY_RUN_INPUT,
    TRANSFORM_STEPS,
    SCRAPE_FINDINGS,
  );
  const receipt = await prepareTurnOn(headers, card);
  const done = await finalize(headers, card.conversationId, receipt, { start_run: true });
  expect(receipt).toMatchObject({ scrape_findings: SCRAPE_FINDINGS });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  const [audit] = await auditRows(
    "workflow.review_completed",
    "conversation_id",
    card.conversationId,
  );
  expect(audit?.metadata).toMatchObject({
    scrape_findings_acknowledged: SCRAPE_FINDINGS,
    approval_source: "click",
  });
});
