import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import { appendSnapshot, loadDraft } from "../../conversations/draft.ts";
import type { DraftDocument } from "../../conversations/types.ts";
import { connectors, workflows } from "../../db/schema/index.ts";
import { resetMockProvider } from "../../llm/mock-provider.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let connectorId: string;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  resetMockProvider();
  srv = await createHttpTestServer("conversation-workflow-reviews-card-save");
  const [connector] = await srv.db
    .insert(connectors)
    .values({
      tenant_id: srv.tenantId,
      slug: "chat-first-users",
      display_name: "Users API",
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url: "https://jsonplaceholder.typicode.com",
    })
    .returning({ id: connectors.id });
  if (!connector) throw new Error("connector fixture missing");
  connectorId = connector.id;
});

afterAll(async () => {
  await srv?.cleanup();
});

type Headers = Record<string, string>;
type Body = Record<string, unknown>;

async function call(path: string, headers: Headers, method = "POST", body?: unknown) {
  const response = await fetch(`${srv.baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as Body };
}

async function openListUsersCard(headers: Headers) {
  const created = await call("/v1/conversations", headers, "POST", {
    connector_id: connectorId,
    initial_message: "please list users from the api",
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  expect(created.body.status).toBe("awaiting_input");
  const conversation = created.body.conversation as { id: string };
  const elicitationId = created.body.pending_elicitation_id;
  if (typeof elicitationId !== "string") throw new Error("the list-users card is not open");
  return { conversationId: conversation.id, elicitationId };
}

function openReview(headers: Headers, card: { conversationId: string; elicitationId: string }) {
  return call(`/v1/conversations/${card.conversationId}/workflow-reviews`, headers, "POST", {
    elicitation_id: card.elicitationId,
    activate: false,
    grant: null,
    schedule: null,
  });
}

function saveDraft(headers: Headers, conversationId: string, receipt: Body) {
  return call(
    `/v1/conversations/${conversationId}/workflow-reviews/${receipt.receipt_id}/finalize`,
    headers,
    "POST",
    { expected_snapshot_digest: receipt.snapshot_digest, save_only: true },
  );
}

function savedListUsers() {
  return srv.db
    .select({ id: workflows.id, lifecycle: workflows.lifecycle })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, "list-users"),
        isNull(workflows.deleted_at),
      ),
    );
}

async function pendingApproval(headers: Headers, conversationId: string) {
  const detail = await call(`/v1/conversations/${conversationId}`, headers, "GET");
  expect(detail.status).toBe(200);
  const summary = detail.body.resume_summary as { pending_approval?: { id: string } | null };
  return summary?.pending_approval ?? null;
}

async function removeSavedListUsers() {
  for (const row of await savedListUsers()) {
    const headers = { authorization: `Bearer ${srv.apiKey}` };
    const removed = await fetch(`${srv.baseUrl}/v1/workflows/${row.id}`, {
      method: "DELETE",
      headers,
    });
    expect(removed.status).toBeLessThan(300);
  }
}

test("saving the list-users card after its review saves exactly one inactive draft", async () => {
  await removeSavedListUsers();
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openListUsersCard(headers);
  const review = await openReview(headers, card);
  expect(review.status, JSON.stringify(review.body)).toBe(201);

  const saved = await saveDraft(headers, card.conversationId, review.body);

  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body.status).toBe("completed");
  const rows = await savedListUsers();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.lifecycle).toBe("draft");
  expect(await pendingApproval(headers, card.conversationId)).toBeNull();
});

test("a double click on save draft saves one draft and no write is refused", async () => {
  await removeSavedListUsers();
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openListUsersCard(headers);
  const review = await openReview(headers, card);
  expect(review.status, JSON.stringify(review.body)).toBe(201);

  const clicks = await Promise.all([
    saveDraft(headers, card.conversationId, review.body),
    saveDraft(headers, card.conversationId, review.body),
  ]);

  expect(clicks.map((click) => click.status)).toEqual([200, 200]);
  expect(clicks.map((click) => click.body.status)).toEqual(["completed", "completed"]);
  expect(await savedListUsers()).toHaveLength(1);
  expect(await pendingApproval(headers, card.conversationId)).toBeNull();
});

test("a save after the draft really changed elsewhere still reports a stale review", async () => {
  await removeSavedListUsers();
  const headers = await browserSessionHeaders(srv, srv.userId);
  const card = await openListUsersCard(headers);
  const review = await openReview(headers, card);
  expect(review.status, JSON.stringify(review.body)).toBe(201);
  const current = (await loadDraft(srv.tenantId, card.conversationId, srv.db)) as DraftDocument & {
    workflow: { description?: string };
  };
  await appendSnapshot(
    srv.tenantId,
    card.conversationId,
    { ...current, workflow: { ...current.workflow, description: "Changed in another tab" } },
    srv.db,
  );

  const saved = await saveDraft(headers, card.conversationId, review.body);

  expect(saved.status).toBe(409);
  expect(saved.body.code).toBe("workflow_review_stale");
  expect(await savedListUsers()).toHaveLength(0);
  expect(await pendingApproval(headers, card.conversationId)).not.toBeNull();
});
