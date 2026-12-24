import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { setConfigKey } from "../../config/loader.ts";
import { createConversation } from "../../conversations/service/index.ts";
import { cancelConversationTurns } from "../../conversations/turns.ts";
import {
  auditLog,
  conversationElicitations,
  conversationToolCalls,
  executions,
  mcpTasks,
  users,
  workflowExecutionAuthorities,
  workflows,
} from "../../db/schema/index.ts";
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
  srv = await createHttpTestServer("conversation-final-run-every-path");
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

async function person(askBeforeWriting: boolean) {
  const label = `every-path-${++sequence}`;
  const [user] = await srv.db
    .insert(users)
    .values({
      tenant_id: srv.tenantId,
      email: `${label}@final-run.test.local`,
      role_id: await builtinRoleId(srv.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("user fixture missing");
  await writeSetupPreferences(
    srv.db,
    { tenant_id: srv.tenantId, user_id: user.id },
    { ask_before_writing: askBeforeWriting },
  );
  const headers = {
    ...(await browserSessionHeaders(srv, user.id)),
    "x-subkit-client": "cockpit",
  };
  return { user_id: user.id, headers };
}

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function creation(askBeforeWriting: boolean, plan: ConverseMockStep[]) {
  const who = await person(askBeforeWriting);
  const created = await createConversation(
    { tenant_id: srv.tenantId, actor_id: who.user_id },
    srv.db,
  );
  const conversation_id = created.conversation.id;
  getMockProvider().setConversePlan(conversation_id, plan);
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, who.headers, {
    message: "Build a workflow that shows tomorrow's weather in Berlin from Open-Meteo.",
  });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  return { ...who, conversation_id };
}

async function pending(conversation_id: string) {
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

async function toolOutputs(conversation_id: string) {
  return srv.db
    .select({
      tool: conversationToolCalls.tool,
      output: conversationToolCalls.output,
      outcome: conversationToolCalls.outcome,
    })
    .from(conversationToolCalls)
    .where(eq(conversationToolCalls.conversation_id, conversation_id))
    .orderBy(asc(conversationToolCalls.created_at));
}

function finalRunCard(row: { tool_name: string; input: unknown }): boolean {
  const intent = (row.input as { commit_intent?: { kind?: unknown } } | null)?.commit_intent;
  return row.tool_name === "ask_user_confirm" && intent?.kind === "save_workflow_draft";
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
  expect(grant.environment).toBe("prod");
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

async function finished(conversation_id: string) {
  const [workflow] = await srv.db
    .select()
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, srv.tenantId),
        eq(workflows.slug, SLUG),
        isNull(workflows.deleted_at),
      ),
    );
  if (!workflow) throw new Error("the card saved no workflow");
  const [authorities, runs, resumes, all] = await Promise.all([
    srv.db
      .select()
      .from(workflowExecutionAuthorities)
      .where(eq(workflowExecutionAuthorities.workflow_id, workflow.id)),
    srv.db.select().from(executions).where(eq(executions.workflow_id, workflow.id)),
    srv.db
      .select()
      .from(mcpTasks)
      .where(
        and(
          eq(mcpTasks.conversation_id, conversation_id),
          eq(mcpTasks.kind, "respond_elicitation"),
        ),
      ),
    srv.db
      .select({ id: workflows.id })
      .from(workflows)
      .where(
        and(
          eq(workflows.tenant_id, srv.tenantId),
          eq(workflows.slug, SLUG),
          isNull(workflows.deleted_at),
        ),
      ),
  ]);
  return { workflow, authorities, runs, resumes, all };
}

async function cleanSlug() {
  await srv.db.execute(
    sql`UPDATE workflows SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = ${SLUG}`,
  );
  await srv.db.execute(
    sql`UPDATE connectors SET deleted_at = now(), slug = slug || '-' || substr(id::text, 1, 8) WHERE tenant_id = ${srv.tenantId} AND slug = 'open-meteo'`,
  );
}

function afterDryRun(tail: ConverseMockStep[]): ConverseMockStep[] {
  const plan = cannedOpenMeteoBerlinPlan(weatherBase);
  const dryRun = plan.findIndex((step) => "tool" in step && step.tool === "dry_run_workflow");
  return [...plan.slice(0, dryRun + 1), ...tail];
}

describe("one final-run card finishes a chat creation on every path", () => {
  for (const askBeforeWriting of [true, false]) {
    test(`ask first ${askBeforeWriting ? "on" : "off"}: one card, one click saves, turns on in production, runs once and resumes`, async () => {
      const c = await creation(askBeforeWriting, cannedOpenMeteoBerlinPlan(weatherBase));
      const open = await pending(c.conversation_id);
      try {
        const outputs = await toolOutputs(c.conversation_id);
        expect(open).toHaveLength(1);
        const [card] = open;
        if (!card) throw new Error("no card");
        expect(finalRunCard(card)).toBe(true);
        expect(JSON.stringify(outputs)).not.toContain("workflow_automation_review");
        const connectorSave = outputs.find((call) => call.tool === "save_connector_draft");
        expect(connectorSave?.output).toMatchObject({ already_persisted: true });
        const redirected = outputs.filter((call) => call.tool === "run_workflow");
        if (!askBeforeWriting) expect(redirected.length).toBeGreaterThan(0);
        for (const call of redirected) {
          expect(call.outcome).toBe("ok");
          expect(call.output).toMatchObject({ status: "final_run_card_follows" });
          expect(call.output).not.toHaveProperty("error_code");
        }

        const done = await clickMainAction(c.conversation_id, card.id, c.headers);
        expect(done.status, JSON.stringify(done.body)).toBe(200);

        const after = await finished(c.conversation_id);
        expect(after.all).toHaveLength(1);
        expect(after.workflow.lifecycle).toBe("active");
        expect(after.authorities).toHaveLength(1);
        expect(after.authorities[0]?.execution_environment).toBe("prod");
        expect(after.runs).toHaveLength(1);
        expect(after.runs[0]?.execution_mode).toBe("prod");
        expect(after.resumes).toHaveLength(1);
        expect(await pending(c.conversation_id)).toHaveLength(0);
      } finally {
        await cleanSlug();
      }
    }, 180_000);
  }

  async function confirmedActive() {
    const c = await creation(false, cannedOpenMeteoBerlinPlan(weatherBase));
    const [first] = await pending(c.conversation_id);
    if (!first) throw new Error("missing creation card");
    const approved = await clickMainAction(c.conversation_id, first.id, c.headers);
    expect(approved.status).toBeLessThan(300);
    const before = await finished(c.conversation_id);
    const { conversation } = await createConversation(
      { tenant_id: srv.tenantId, actor_id: c.user_id, workflow_id: before.workflow.id },
      srv.db,
    );
    return { c, before, conversation_id: conversation.id };
  }

  async function editTurn(
    c: { headers: Record<string, string> },
    conversation_id: string,
    workflow_id: string,
    patches: unknown[],
    message: string,
  ) {
    getMockProvider().setConversePlan(conversation_id, [
      { tool: "open_workflow_draft", args: { workflow: workflow_id } },
      { tool: "edit_workflow_patch", args: { patches } },
      { tool: "dry_run_workflow", args: { input: {} } },
      { text: "The changed version is ready." },
    ]);
    const turn = await send(`/v1/conversations/${conversation_id}/messages`, c.headers, {
      message,
    });
    expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  }

  test("bug #1698: an edit that does not widen a confirmed workflow goes live without a final-run card", async () => {
    const { c, before, conversation_id } = await confirmedActive();
    try {
      await editTurn(
        c,
        conversation_id,
        before.workflow.id,
        [
          { op: "replace", path: "/name", value: "Daily weather report" },
          {
            op: "replace",
            path: "/steps/1/expression",
            value:
              "const d = input.scope.forecast.data.daily; return { date: d.time[1], high_c: d.temperature_2m_max[1], low_c: d.temperature_2m_min[1] };",
          },
        ],
        "Rename this workflow to Daily weather report, drop the rain field and preview the change.",
      );
      expect((await pending(conversation_id)).filter(finalRunCard)).toHaveLength(0);
      const after = await finished(conversation_id);
      expect(after.workflow.id).toBe(before.workflow.id);
      expect(after.workflow.lifecycle).toBe("active");
      expect(after.workflow.current_version_id).not.toBe(before.workflow.current_version_id);
      expect(after.workflow.draft_version_id).toBeNull();
      expect(after.workflow.name).toBe("Daily weather report");
      expect(after.runs).toHaveLength(before.runs.length);
      const live = after.authorities.filter(
        (authority) =>
          authority.workflow_version_id === after.workflow.current_version_id &&
          authority.revoked_at === null,
      );
      expect(live).toHaveLength(1);
      expect(live[0]?.execution_environment).toBe("prod");
      expect(live[0]?.inherited_from).not.toBeNull();
      const recorded = await srv.db
        .select({ metadata: auditLog.metadata, reason: auditLog.reason })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.tenant_id, srv.tenantId),
            eq(auditLog.action, "workflow.updated"),
            eq(auditLog.resource_id, before.workflow.id),
            sql`${auditLog.metadata}->>'operation' = 'activate_unchanged_revision'`,
          ),
        );
      expect(recorded).toHaveLength(1);
      expect(recorded[0]?.metadata).toMatchObject({
        reason: "effects_unchanged",
        previous_version_id: before.workflow.current_version_id,
        workflow_version_id: after.workflow.current_version_id,
        conversation_id,
      });
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("bug #1698: the review call for a non-widening edit reports it live instead of promising a card", async () => {
    const { c, before, conversation_id } = await confirmedActive();
    try {
      getMockProvider().setConversePlan(conversation_id, [
        { tool: "open_workflow_draft", args: { workflow: before.workflow.id } },
        {
          tool: "edit_workflow_patch",
          args: { patches: [{ op: "replace", path: "/name", value: "Weather for Berlin" }] },
        },
        { tool: "dry_run_workflow", args: { input: {} } },
        { tool: "review_workflow_automation", args: { workflow_id: before.workflow.id } },
        { text: "Version is live." },
      ]);
      const turn = await send(`/v1/conversations/${conversation_id}/messages`, c.headers, {
        message: "Rename this workflow to Weather for Berlin and put it live.",
      });
      expect(turn.status, JSON.stringify(turn.body)).toBe(200);
      const review = (await toolOutputs(conversation_id)).find(
        (call) => call.tool === "review_workflow_automation",
      );
      const after = await finished(conversation_id);
      expect(review?.output).toMatchObject({
        status: "activated_effects_unchanged",
        reason: "effects_unchanged",
        workflow_id: before.workflow.id,
        current_version_id: after.workflow.current_version_id,
        previous_version_id: before.workflow.current_version_id,
      });
      expect((await pending(conversation_id)).filter(finalRunCard)).toHaveLength(0);
      expect(after.workflow.current_version_id).not.toBe(before.workflow.current_version_id);
      expect(after.workflow.name).toBe("Weather for Berlin");
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("an edit that widens an active workflow opens one card for the changed version", async () => {
    const { c, before, conversation_id } = await confirmedActive();
    const conversation = { id: conversation_id };
    try {
      await editTurn(
        c,
        conversation_id,
        before.workflow.id,
        [{ op: "replace", path: "/steps/0/path", value: "/v1/archive" }],
        "Read the archive endpoint instead and preview the change.",
      );
      const cards = await pending(conversation.id);
      expect(cards.filter(finalRunCard)).toHaveLength(1);
      const after = await finished(conversation.id);
      expect(after.workflow.current_version_id).toBe(before.workflow.current_version_id);
      expect(after.runs.length).toBe(before.runs.length);
      const [editCard] = cards.filter(finalRunCard);
      if (!editCard) throw new Error("missing edit card");
      const confirmation = await clickMainAction(conversation.id, editCard.id, c.headers);
      expect(confirmation.status, JSON.stringify(confirmation.body)).toBe(200);
      const updated = await finished(conversation.id);
      expect(updated.workflow.id).toBe(before.workflow.id);
      expect(updated.workflow.current_version_id).not.toBe(before.workflow.current_version_id);
      expect(updated.runs).toHaveLength(before.runs.length + 1);
      expect(
        updated.runs.some((run) => run.workflow_version_id === updated.workflow.current_version_id),
      ).toBe(true);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("a review call for the new workflow leads to the same one card, not the automation review", async () => {
    const c = await creation(
      false,
      afterDryRun([
        { tool: "review_workflow_automation", args: { workflow_id: "$saved_workflow_id" } },
        { text: "Here is the trial result." },
      ]),
    );
    try {
      const open = await pending(c.conversation_id);
      expect(open).toHaveLength(1);
      expect(open[0] && finalRunCard(open[0])).toBe(true);
      const outputs = await toolOutputs(c.conversation_id);
      expect(JSON.stringify(outputs)).not.toContain("workflow_automation_review");
      expect(
        outputs.find((call) => call.tool === "review_workflow_automation")?.output,
      ).toMatchObject({ status: "final_run_card_follows" });
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("the agent's own save question is the one card, and not now does not reopen it", async () => {
    const c = await creation(
      true,
      afterDryRun([
        {
          tool: "ask_user_confirm",
          args: {
            question: "Save and run the weather workflow?",
            kind: "save_workflow_draft",
            summary: "Save the weather workflow",
          },
        },
        { text: "Okay, nothing was saved." },
      ]),
    );
    try {
      const open = await pending(c.conversation_id);
      expect(open).toHaveLength(1);
      const [card] = open;
      if (!card) throw new Error("no card");
      expect(finalRunCard(card)).toBe(true);
      const declined = await send(
        `/v1/conversations/${c.conversation_id}/elicitations/${card.id}/respond`,
        c.headers,
        { output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);
      expect(await pending(c.conversation_id)).toHaveLength(0);
    } finally {
      await cleanSlug();
    }
  }, 180_000);
});

async function askToRun(conversation_id: string, headers: Record<string, string>) {
  getMockProvider().setConversePlan(conversation_id, [
    { tool: "run_workflow", args: { workflow: SLUG, input: {} } },
    { text: "The card below runs it." },
  ]);
  const turn = await send(`/v1/conversations/${conversation_id}/messages`, headers, {
    message: "Run the weather workflow now.",
  });
  expect(turn.status, JSON.stringify(turn.body)).toBe(200);
  const runs = (await toolOutputs(conversation_id)).filter((call) => call.tool === "run_workflow");
  return runs.at(-1);
}

async function savedOnly(askBeforeWriting: boolean) {
  const c = await creation(askBeforeWriting, cannedOpenMeteoBerlinPlan(weatherBase));
  const [card] = await pending(c.conversation_id);
  if (!card || !finalRunCard(card)) throw new Error("no final card");
  const saved = await send(`/v1/conversations/${c.conversation_id}/messages`, c.headers, {
    message: "nur speichern",
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  await cancelConversationTurns(srv.db, srv.tenantId, c.conversation_id);
  expect(await pending(c.conversation_id)).toHaveLength(0);
  const after = await finished(c.conversation_id);
  expect(after.workflow.current_version_id).toBeNull();
  expect(after.runs).toHaveLength(0);
  return c;
}

describe("a promised final-run card always opens", () => {
  test("after only save, asking to run it opens the final card in the same turn", async () => {
    const c = await savedOnly(false);
    try {
      const run = await askToRun(c.conversation_id, c.headers);
      expect(run?.output).toMatchObject({ status: "final_run_card_follows" });
      const open = await pending(c.conversation_id);
      expect(open).toHaveLength(1);
      expect(open[0] && finalRunCard(open[0])).toBe(true);
      expect((await finished(c.conversation_id)).runs).toHaveLength(0);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  test("after not now, asking to run it opens the final card again", async () => {
    const c = await creation(false, cannedOpenMeteoBerlinPlan(weatherBase));
    try {
      const [card] = await pending(c.conversation_id);
      if (!card) throw new Error("no card");
      const declined = await send(
        `/v1/conversations/${c.conversation_id}/elicitations/${card.id}/respond`,
        c.headers,
        { output: { confirmed: false } },
      );
      expect(declined.status, JSON.stringify(declined.body)).toBeLessThan(300);
      const run = await askToRun(c.conversation_id, c.headers);
      expect(run?.output).toMatchObject({ status: "final_run_card_follows" });
      const open = await pending(c.conversation_id);
      expect(open).toHaveLength(1);
      expect(open[0] && finalRunCard(open[0])).toBe(true);
    } finally {
      await cleanSlug();
    }
  }, 180_000);

  for (const askBeforeWriting of [false, true])
    test(`ask first ${askBeforeWriting ? "on" : "off"}: a saved but never confirmed workflow run from another chat ends at its one final card, and one click runs it`, async () => {
      const c = await savedOnly(askBeforeWriting);
      try {
        const other = await createConversation(
          { tenant_id: srv.tenantId, actor_id: c.user_id },
          srv.db,
        );
        const run = await askToRun(other.conversation.id, c.headers);
        expect(run?.outcome).toBe("ok");
        expect(run?.output).toMatchObject({ status: "final_run_card_follows" });
        expect(run?.output).not.toHaveProperty("error_code");
        const open = await pending(other.conversation.id);
        expect(open).toHaveLength(1);
        const [card] = open;
        if (!card || !finalRunCard(card)) throw new Error("no final card in the other chat");
        const done = await clickMainAction(other.conversation.id, card.id, c.headers);
        expect(done.status, JSON.stringify(done.body)).toBe(200);
        const after = await finished(other.conversation.id);
        expect(after.all).toHaveLength(1);
        expect(after.workflow.lifecycle).toBe("active");
        expect(after.runs).toHaveLength(1);
        expect(after.runs[0]?.execution_mode).toBe("prod");
      } finally {
        await cleanSlug();
      }
    }, 180_000);
});

function withDestructiveStep(plan: ConverseMockStep[]): ConverseMockStep[] {
  return plan.map((step) => {
    if (!("tool" in step) || step.tool !== "edit_workflow_patch") return step;
    const args = step.args as { patches: unknown[] };
    if (!args.patches.some((patch) => JSON.stringify(patch).includes('"forecast"'))) return step;
    return {
      ...step,
      args: {
        ...args,
        patches: [
          ...args.patches,
          {
            op: "add",
            path: "/steps/-",
            value: {
              kind: "request",
              id: "purge",
              method: "DELETE",
              connector_id: "$saved_connector_id",
              path: "/v1/forecast",
            },
          },
        ],
      },
    };
  });
}

describe("the final card is only offered when one click can really do what it says", () => {
  test("a draft the approval gate refuses gets no card, no promise, and none on a bare follow-up", async () => {
    const plan = withDestructiveStep(cannedOpenMeteoBerlinPlan(weatherBase));
    const c = await creation(false, plan);
    try {
      expect((await pending(c.conversation_id)).filter(finalRunCard)).toHaveLength(0);
      const promised = (await toolOutputs(c.conversation_id)).filter(
        (call) => (call.output as { status?: unknown } | null)?.status === "final_run_card_follows",
      );
      expect(promised).toEqual([]);

      getMockProvider().setConversePlan(c.conversation_id, [{ text: "Not approvable yet." }]);
      const again = await send(`/v1/conversations/${c.conversation_id}/messages`, c.headers, {
        message: "what now?",
      });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect((await pending(c.conversation_id)).filter(finalRunCard)).toHaveLength(0);
    } finally {
      await cancelConversationTurns(srv.db, srv.tenantId, c.conversation_id).catch(() => undefined);
      await cleanSlug();
    }
  }, 120_000);
});
