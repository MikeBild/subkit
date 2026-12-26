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
  conversationElicitations,
  conversations,
  executions,
  externalApprovalPolicies,
  mcpTasks,
  workflowExecutionAuthorities,
  workflowReviewReceipts,
  workflows,
} from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { getMockProvider, resetMockProvider } from "../../llm/mock-provider.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
const originalProvider = testEnv.LLM_PROVIDER;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  resetMockProvider();
  srv = await createHttpTestServer("conversation-final-run-typed");
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

const DRY_RUN_INPUT = { day: "tomorrow", city: "Berlin" };
const SAVE_CARD = { question: "Save and run?", commit_intent: { kind: "save_workflow_draft" } };

const TRANSFORM = [{ id: "result", kind: "transform", expression: "return { ok: true };" }];
const SEND_URL = "https://api.lieferdienst-berlin.de/v1/send";

async function conversationWithDraft(
  slug: string,
  status: "active" | "awaiting_input",
  steps: Array<Record<string, unknown>> = TRANSFORM,
  findings: Array<{ target_url: string; message: string }> = [],
) {
  const [conversation] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, owner_id: srv.userId, status })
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
      { ok: true, summary: "dry run passed", input: DRY_RUN_INPUT },
    ),
    srv.db,
  );
  return conversation.id;
}

async function openCard(conversation_id: string, summary = "Save and run") {
  const [elicitation] = await srv.db
    .insert(conversationElicitations)
    .values({
      tenant_id: srv.tenantId,
      conversation_id,
      tool_name: "ask_user_confirm",
      summary,
      input: SAVE_CARD,
      status: "pending",
    })
    .returning({ id: conversationElicitations.id });
  if (!elicitation) throw new Error("elicitation fixture missing");
  return elicitation.id;
}

async function say(conversation_id: string, message: string, headers: Record<string, string>) {
  const response = await app.request(`/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ message }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function savedWorkflow(slug: string) {
  const [row] = await srv.db
    .select()
    .from(workflows)
    .where(and(eq(workflows.tenant_id, srv.tenantId), eq(workflows.slug, slug)));
  return row;
}

async function effectsOf(workflow_id: string, conversation_id: string) {
  const [authorities, runs, resumes] = await Promise.all([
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
  ]);
  return { authorities, runs, resumes };
}

async function audited(action: string, key: string, value: string) {
  const rows = await srv.db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, srv.tenantId), eq(auditLog.action, action)));
  return rows
    .map((row) => row.metadata as Record<string, unknown>)
    .filter((metadata) => metadata[key] === value);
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

function modelCalls(): number {
  return getMockProvider().toolPalettes.length;
}

test("a typed ja on the one open final card saves, turns on in production, runs once and resumes", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "typed-yes-weather";
  const conversation_id = await conversationWithDraft(slug, "awaiting_input");
  await openCard(conversation_id);
  const before = modelCalls();

  const reply = await say(conversation_id, "ja", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(modelCalls()).toBe(before);
  const workflow = await savedWorkflow(slug);
  if (!workflow) throw new Error("the typed yes saved nothing");
  expect(workflow.lifecycle).toBe("active");
  const effects = await effectsOf(workflow.id, conversation_id);
  expect(effects.authorities).toHaveLength(1);
  expect(effects.authorities[0]?.execution_environment).toBe("prod");
  expect(effects.runs).toHaveLength(1);
  expect(effects.runs[0]?.execution_mode).toBe("prod");
  expect(effects.resumes).toHaveLength(1);
  const [completed] = await audited(
    "workflow.review_completed",
    "conversation_id",
    conversation_id,
  );
  expect(completed).toMatchObject({ approval_source: "typed", run_requested: true });
  const granted = await audited("workflow.authority_granted", "conversation_id", conversation_id);
  expect(granted).toHaveLength(1);
  expect(granted[0]).toMatchObject({ approval_source: "typed" });
  expect(await pendingCards(conversation_id)).toHaveLength(0);
});

test("only save as a typed reply saves the workflow without turning it on or running it", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "typed-save-only-weather";
  const conversation_id = await conversationWithDraft(slug, "awaiting_input");
  await openCard(conversation_id);

  const reply = await say(conversation_id, "nur speichern", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const workflow = await savedWorkflow(slug);
  if (!workflow) throw new Error("the typed save saved nothing");
  const effects = await effectsOf(workflow.id, conversation_id);
  expect(effects.authorities).toHaveLength(0);
  expect(effects.runs).toHaveLength(0);
  expect(effects.resumes).toHaveLength(1);
  const [completed] = await audited(
    "workflow.review_completed",
    "conversation_id",
    conversation_id,
  );
  expect(completed).toMatchObject({
    approval_source: "typed",
    saved_only: true,
    run_requested: false,
  });
});

test("a typed ja with two open cards asks once which one and saves nothing", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "typed-two-cards-weather";
  const conversation_id = await conversationWithDraft(slug, "awaiting_input");
  const first = await openCard(conversation_id, "Save the weather workflow");
  const second = await openCard(conversation_id, "Save the weather workflow again");
  const before = modelCalls();

  const reply = await say(conversation_id, "ja", headers);
  const again = await say(conversation_id, "ja", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(again.status, JSON.stringify(again.body)).toBe(200);
  expect(modelCalls()).toBe(before);
  expect(await savedWorkflow(slug)).toBeUndefined();
  const open = await pendingCards(conversation_id);
  const choices = open.filter((row) => row.tool_name === "ask_user_choice");
  expect(choices).toHaveLength(1);
  const options =
    (choices[0]?.input as { options?: Array<{ value: string }> } | undefined)?.options ?? [];
  expect(options.map((option) => option.value).sort()).toEqual([first, second].sort());
  expect(await audited("workflow.review_completed", "conversation_id", conversation_id)).toEqual(
    [],
  );
});

test("picking the card after a typed ja confirms that card as the person who picked it", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "typed-picked-card-weather";
  const conversation_id = await conversationWithDraft(slug, "awaiting_input");
  const first = await openCard(conversation_id, "Save the weather workflow");
  const second = await openCard(conversation_id, "Save the weather workflow again");
  await say(conversation_id, "ja", headers);
  const [choice] = (await pendingCards(conversation_id)).filter(
    (row) => row.tool_name === "ask_user_choice",
  );
  if (!choice) throw new Error("the typed ja asked nothing");

  const response = await app.request(
    `/v1/conversations/${conversation_id}/elicitations/${choice.id}/respond`,
    { method: "POST", headers, body: JSON.stringify({ output: { value: first } }) },
  );

  expect(response.status, await response.clone().text()).toBe(200);
  const workflow = await savedWorkflow(slug);
  if (!workflow) throw new Error("the picked card saved nothing");
  expect(workflow.lifecycle).toBe("active");
  const effects = await effectsOf(workflow.id, conversation_id);
  expect(effects.authorities).toHaveLength(1);
  expect(effects.runs).toHaveLength(1);
  const [completed] = await audited(
    "workflow.review_completed",
    "conversation_id",
    conversation_id,
  );
  expect(completed).toMatchObject({ approval_source: "typed", run_requested: true });
  const [picked] = await srv.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.id, choice.id));
  expect(picked?.status).toBe("resolved");
  expect(picked?.decided_by).toBe(srv.userId);
  expect(picked?.decided_by_kind).toBe("user");
  expect((await pendingCards(conversation_id)).map((row) => row.id)).toEqual([second]);
});

test("a typed ja without an open final card is not an approval", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "typed-no-card-weather";
  const conversation_id = await conversationWithDraft(slug, "active");
  getMockProvider().setConversePlan(conversation_id, [{ text: "Alles klar." }]);

  const reply = await say(conversation_id, "ja", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(await savedWorkflow(slug)).toBeUndefined();
  expect(await audited("workflow.review_completed", "conversation_id", conversation_id)).toEqual(
    [],
  );
  const receipts = await srv.db
    .select({ status: workflowReviewReceipts.status })
    .from(workflowReviewReceipts)
    .where(eq(workflowReviewReceipts.conversation_id, conversation_id));
  expect(receipts.filter((receipt) => receipt.status === "completed")).toHaveLength(0);
  expect(await pendingCards(conversation_id)).toHaveLength(1);
});

test("a matching workspace rule confirms the final card right after it opens", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "rule-confirmed-delivery";
  await srv.db.delete(externalApprovalPolicies);
  await srv.db.insert(externalApprovalPolicies).values({
    tenant_id: srv.tenantId,
    revision: 3,
    rules: [{ area: "http", connector_id: null, operation: `POST ${SEND_URL}`, mode: "allow" }],
    adopted: [],
  });
  const conversation_id = await conversationWithDraft(slug, "active", [
    { id: "send", kind: "request", method: "POST", url: SEND_URL, body: {} },
  ]);
  getMockProvider().setConversePlan(conversation_id, [
    { tool: "save_workflow_draft", args: {} },
    { text: "Gespeichert." },
  ]);

  const reply = await say(conversation_id, "Mach den Versand-Workflow fertig.", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const workflow = await savedWorkflow(slug);
  if (!workflow) throw new Error("the rule confirmed nothing");
  expect(workflow.lifecycle).toBe("active");
  const effects = await effectsOf(workflow.id, conversation_id);
  expect(effects.authorities).toHaveLength(1);
  expect(effects.runs).toHaveLength(1);
  expect(effects.resumes).toHaveLength(0);
  expect(JSON.stringify(reply.body.events)).toContain("Gespeichert.");
  const ruleIds = [`http|*|POST ${SEND_URL}`];
  const [completed] = await audited(
    "workflow.review_completed",
    "conversation_id",
    conversation_id,
  );
  expect(completed).toMatchObject({
    approval_source: "rule",
    approval_rule_ids: ruleIds,
    approval_rule_revision: 3,
  });
  const granted = await audited("workflow.authority_granted", "conversation_id", conversation_id);
  expect(granted[0]).toMatchObject({ approval_source: "rule", approval_rule_ids: ruleIds });
  const used = await audited(
    "workspace.external_approval_used",
    "conversation_id",
    conversation_id,
  );
  expect(used).toEqual([
    expect.objectContaining({ approval_kind: "rule", rule_ids: ruleIds, revision: 3 }),
  ]);
  const [receipt] = await srv.db
    .select({ snapshot: workflowReviewReceipts.snapshot })
    .from(workflowReviewReceipts)
    .where(eq(workflowReviewReceipts.conversation_id, conversation_id));
  expect(receipt?.snapshot).toMatchObject({
    approval_source: "rule",
    approval_rule: { ids: ruleIds, revision: 3, name: `POST ${SEND_URL}` },
  });
  expect(await pendingCards(conversation_id)).toHaveLength(0);
  await srv.db.delete(externalApprovalPolicies);
});

for (const askFirst of [true, false]) {
  test(`a rule-confirmed final card sends the first run's writes with ask-first ${askFirst ? "on" : "off"}`, async () => {
    const headers = await browserSessionHeaders(srv, srv.userId);
    const slug = `rule-confirmed-writes-${askFirst ? "ask" : "free"}`;
    const owner = { tenant_id: srv.tenantId, user_id: srv.userId };
    await srv.db.delete(externalApprovalPolicies);
    await srv.db.insert(externalApprovalPolicies).values({
      tenant_id: srv.tenantId,
      revision: 4,
      rules: [{ area: "http", connector_id: null, operation: `POST ${SEND_URL}`, mode: "allow" }],
      adopted: [],
    });
    await writeSetupPreferences(srv.db, owner, { ask_before_writing: askFirst });
    const conversation_id = await conversationWithDraft(slug, "active", [
      { id: "send", kind: "request", method: "POST", url: SEND_URL, body: {} },
    ]);
    getMockProvider().setConversePlan(conversation_id, [
      { tool: "save_workflow_draft", args: {} },
      { text: "Gespeichert." },
    ]);

    const reply = await say(conversation_id, "Mach den Versand-Workflow fertig.", headers);

    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const workflow = await savedWorkflow(slug);
    if (!workflow) throw new Error("the rule confirmed nothing");
    const { runs } = await effectsOf(workflow.id, conversation_id);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.hold_writes).toBe(false);
    expect(runs[0]?.execution_authority_id).not.toBeNull();
    await writeSetupPreferences(srv.db, owner, { ask_before_writing: false });
    await srv.db.delete(externalApprovalPolicies);
  });
}

test("AC-5: a workspace rule cannot acknowledge yellow findings for the user", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  await srv.db.delete(externalApprovalPolicies);
  await srv.db.insert(externalApprovalPolicies).values({
    tenant_id: srv.tenantId,
    revision: 3,
    rules: [{ area: "http", connector_id: null, operation: `POST ${SEND_URL}`, mode: "allow" }],
    adopted: [],
  });
  const findings = [{ target_url: "https://example.com", message: "Cannot verify robots.txt." }];
  const conversation_id = await conversationWithDraft(
    "yellow-rule-held",
    "active",
    [{ id: "send", kind: "request", method: "POST", url: SEND_URL, body: {} }],
    findings,
  );
  getMockProvider().setConversePlan(conversation_id, [
    { tool: "save_workflow_draft", args: {} },
    { text: "Review the yellow findings on the final card." },
  ]);
  const reply = await say(conversation_id, "Prepare the workflow.", headers);
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(await audited("workflow.review_completed", "conversation_id", conversation_id)).toEqual(
    [],
  );
  const cards = await pendingCards(conversation_id);
  expect(cards).toHaveLength(1);
  expect(cards[0]?.input).toMatchObject({ scrape_findings: findings });
  const workflow = await savedWorkflow("yellow-rule-held");
  if (workflow) {
    const effects = await effectsOf(workflow.id, conversation_id);
    expect(effects.authorities).toHaveLength(0);
    expect(effects.runs).toHaveLength(0);
  }
});
