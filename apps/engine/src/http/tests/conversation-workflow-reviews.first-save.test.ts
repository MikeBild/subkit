import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  createEmptyDraftDocument,
  withLatestPreview,
  withWorkflowInspection,
} from "../../conversations/authoring-state/index.ts";
import { appendSnapshot } from "../../conversations/draft.ts";
import type { WorkflowDraftDocument } from "../../conversations/types.ts";
import { upsertCredential } from "../../credentials/service.ts";
import { connectors, conversationElicitations, conversations } from "../../db/schema/index.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let githubConnectorId: string;
let signedInConnectorId: string;

beforeAll(async () => {
  srv = await createHttpTestServer("conversation-workflow-reviews-first-save");
  const [connector] = await srv.db
    .insert(connectors)
    .values({
      tenant_id: srv.tenantId,
      slug: "github-public",
      display_name: "GitHub (public)",
      driver: "http",
      environment: "dev",
      auth_type: "none",
      base_url: "https://api.github.com",
    })
    .returning({ id: connectors.id });
  if (!connector) throw new Error("connector fixture missing");
  githubConnectorId = connector.id;
  const [signedIn] = await srv.db
    .insert(connectors)
    .values({
      tenant_id: srv.tenantId,
      slug: "github-signed-in",
      display_name: "GitHub (signed in)",
      driver: "http",
      environment: "dev",
      auth_type: "bearer",
      base_url: "https://api.github.com",
    })
    .returning({ id: connectors.id });
  if (!signedIn) throw new Error("signed-in connector fixture missing");
  signedInConnectorId = signedIn.id;
  await upsertCredential(
    {
      tenant_id: srv.tenantId,
      connector_id: signedIn.id,
      environment: "dev",
      mode: "bearer",
      value: { mode: "bearer", token: "fixture-token" },
      actor_id: null,
    },
    srv.db,
  );
});

afterAll(async () => {
  await srv?.cleanup();
});

type Actions = { activate: boolean; grant: unknown; schedule: null };

const saveOnlyActions: Actions = { activate: false, grant: null, schedule: null };

function grantIn(environment: "dev" | "prod"): Actions {
  const now = getTestNow();
  return {
    activate: true,
    grant: {
      environment,
      valid_from: new Date(now - 60_000).toISOString(),
      valid_until: new Date(now + 86_400_000).toISOString(),
      max_runs: 3,
    },
    schedule: null,
  };
}

function githubIssues(
  slug: string,
  resultExpression = "return input.scope.list_issues.data;",
  connector_id = githubConnectorId,
): WorkflowDraftDocument {
  return {
    name: `GitHub open issues ${slug}`,
    slug,
    description: "Lists open issues of a public repository",
    steps: [
      {
        id: "list_issues",
        kind: "request",
        method: "GET",
        connector_id,
        path: "/repos/skorfmann/durableflow/issues?state=open",
      },
      { id: "result", kind: "transform", expression: resultExpression },
    ],
  };
}

async function pendingSave(workflow: WorkflowDraftDocument) {
  const [conversation] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, owner_id: srv.userId, status: "awaiting_input" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("conversation fixture missing");
  await appendSnapshot(
    srv.tenantId,
    conversation.id,
    withLatestPreview(
      withWorkflowInspection({ ...createEmptyDraftDocument("workflow_authoring"), workflow }),
      { ok: true, summary: "held preview passed" },
    ),
    srv.db,
  );
  const [elicitation] = await srv.db
    .insert(conversationElicitations)
    .values({
      tenant_id: srv.tenantId,
      conversation_id: conversation.id,
      tool_name: "ask_user_confirm",
      summary: "Save the workflow draft",
      input: { question: "Save?", commit_intent: { kind: "save_workflow_draft" } },
      status: "pending",
    })
    .returning({ id: conversationElicitations.id });
  if (!elicitation) throw new Error("elicitation fixture missing");
  return { conversationId: conversation.id, elicitationId: elicitation.id };
}

async function prepare(ids: { conversationId: string; elicitationId: string }, actions: Actions) {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const response = await fetch(
    `${srv.baseUrl}/v1/conversations/${ids.conversationId}/workflow-reviews`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ elicitation_id: ids.elicitationId, ...actions }),
    },
  );
  return {
    headers,
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

async function prepareAndFinalize(workflow: WorkflowDraftDocument, actions: Actions) {
  const ids = await pendingSave(workflow);
  const prepared = await prepare(ids, actions);
  expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
  const response = await fetch(
    `${srv.baseUrl}/v1/conversations/${ids.conversationId}/workflow-reviews/${prepared.body.receipt_id}/finalize`,
    {
      method: "POST",
      headers: prepared.headers,
      body: JSON.stringify({
        expected_snapshot_digest: prepared.body.snapshot_digest,
        ...(actions.activate ? {} : { save_only: true }),
      }),
    },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

test("the first save of a connector-backed draft completes on the first attempt", async () => {
  const outcome = await prepareAndFinalize(githubIssues("first-save-only"), saveOnlyActions);
  expect(outcome.status, JSON.stringify(outcome.body)).toBe(200);
});

test("the first save and activation in the test environment completes on the first attempt", async () => {
  const outcome = await prepareAndFinalize(githubIssues("first-save-activate"), grantIn("dev"));
  expect(outcome.status, JSON.stringify(outcome.body)).toBe(200);
});

test("a superseded save confirmation is not reported as a concurrent change", async () => {
  const ids = await pendingSave(githubIssues("superseded-confirmation"));
  await srv.db
    .update(conversationElicitations)
    .set({ status: "cancelled", decision_reason: "superseded_by_new_elicitation" })
    .where(eq(conversationElicitations.id, ids.elicitationId));
  const prepared = await prepare(ids, saveOnlyActions);
  expect(prepared.body.code).toBe("review_elicitation_unavailable");
  expect(prepared.status).not.toBe(409);
});

test("activation the environment cannot run is refused as blocked, not as a concurrent change", async () => {
  const ids = await pendingSave(
    githubIssues("activation-unavailable", undefined, signedInConnectorId),
  );
  const prepared = await prepare(ids, grantIn("prod"));
  expect(prepared.body.code).toBe("workflow_review_authority_unavailable");
  expect(prepared.status).toBe(422);
});

test("a save the definition check refuses names the reason instead of reporting a change", async () => {
  const outcome = await prepareAndFinalize(
    githubIssues("refused-definition", "return { issues: steps.list_issues.body };"),
    saveOnlyActions,
  );
  expect(outcome.body.code).toBe("invalid_definition");
  expect(outcome.status).toBe(422);
  expect(String(outcome.body.message)).toContain("steps.result.expression");
});
