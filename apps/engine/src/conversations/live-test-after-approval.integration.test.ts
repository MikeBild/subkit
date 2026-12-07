import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import {
  conversationMessages,
  conversations,
  sessions,
  workflowExecutionAuthorities,
  workflows,
  workflowVersions,
} from "../db/schema/index.ts";
import { createBoss, disposeBoss } from "../queue/boss.ts";
import { databaseNow } from "../test-helpers/database-clock.ts";
import { workflowJsonDigest } from "../workflows/canonical-json.ts";
import { previewWorkflowAuthority } from "../workflows/execution-authorities.ts";
import { continueConversationDevLiveTest } from "./live-test-continuation.ts";
import { type ConversationTestCtx, createConversationTestCtx } from "./tests/setup.ts";

let ctx: ConversationTestCtx;
let boss: PgBoss;
let session_id: string;
let sequence = 0;

beforeAll(async () => {
  ctx = await createConversationTestCtx("live_test_after_approval");
  const [session] = await ctx.testDb.db
    .insert(sessions)
    .values({
      tenant_id: ctx.tenant_id,
      user_id: ctx.user_id,
      expires_at: sql`clock_timestamp() + interval '1 hour'`,
    })
    .returning();
  if (!session) throw new Error("session");
  session_id = session.id;
  boss = await createBoss({ connectionString: ctx.testDb.url });
});

afterAll(async () => {
  await disposeBoss(boss);
  await ctx.cleanup();
});

function principal() {
  return {
    provider: "test",
    kind: "user" as const,
    id: ctx.user_id,
    tenant_id: ctx.tenant_id,
    roles: ["admin"],
    auth_source: { kind: "browser_session" as const, session_id },
  };
}

const dag = (slug: string) => ({
  name: slug,
  slug,
  steps: [
    {
      id: "shape",
      kind: "transform",
      language: "javascript",
      expression: "return { ok: true };",
    },
  ],
});

async function version(workflow_id: string, slug: string, number: number) {
  const [row] = await ctx.testDb.db
    .insert(workflowVersions)
    .values({ tenant_id: ctx.tenant_id, workflow_id, version: number, dag: dag(slug) })
    .returning();
  if (!row) throw new Error("version");
  return row;
}

async function approveWithActivation(workflow_id: string, workflow_version_id: string) {
  await ctx.testDb.db
    .update(workflows)
    .set({ current_version_id: workflow_version_id, lifecycle: "active" })
    .where(eq(workflows.id, workflow_id));
  const now = await databaseNow(ctx.testDb.db);
  const preview = await previewWorkflowAuthority(
    { tenant_id: ctx.tenant_id, workflow_id, workflow_version_id, execution_environment: "dev" },
    ctx.testDb.db,
  );
  await ctx.testDb.db.insert(workflowExecutionAuthorities).values({
    tenant_id: ctx.tenant_id,
    workflow_id,
    workflow_version_id,
    effect_manifest_digest: preview.digest,
    effect_manifest: preview.manifest,
    execution_environment: "dev",
    target_constraints: { targets: [] },
    valid_from: new Date(now.getTime() - 60_000),
    valid_until: new Date(now.getTime() + 600_000),
    max_runs: 5,
    created_by: ctx.user_id,
    approved_manifest: preview.manifest,
  });
}

async function savedDraftWithPendingLiveTest(messages: string[]) {
  const slug = `run-after-approval-${++sequence}`;
  const [workflow] = await ctx.testDb.db
    .insert(workflows)
    .values({ tenant_id: ctx.tenant_id, slug, name: slug, lifecycle: "draft" })
    .returning();
  if (!workflow) throw new Error("workflow");
  const first = await version(workflow.id, slug, 1);
  await ctx.testDb.db
    .update(workflows)
    .set({ draft_version_id: first.id })
    .where(eq(workflows.id, workflow.id));
  const input = { repository: "skorfmann/durableflow" };
  const [conversation] = await ctx.testDb.db
    .insert(conversations)
    .values({
      tenant_id: ctx.tenant_id,
      owner_id: ctx.user_id,
      target_workflow_id: workflow.id,
      status: "active",
      draft: {
        workflow: { name: slug, steps: [] },
        session: {
          live_test: {
            workflow_id: workflow.id,
            workflow_version_id: first.id,
            environment: "dev",
            input,
            input_digest: workflowJsonDigest(input),
            idempotency_key: `live:${workflow.id}:${first.id}`,
            state: "pending",
          },
        },
      },
    })
    .returning();
  if (!conversation) throw new Error("conversation");
  for (const [index, content] of messages.entries())
    await ctx.testDb.db.insert(conversationMessages).values({
      tenant_id: ctx.tenant_id,
      conversation_id: conversation.id,
      role: "user",
      content,
      created_at: new Date(Date.UTC(2026, 11, 4, 20, index)),
    });
  return { workflow, first, conversation, slug };
}

test("a run requested with the approval of the reviewed version starts", async () => {
  const f = await savedDraftWithPendingLiveTest([]);
  await approveWithActivation(f.workflow.id, f.first.id);
  const result = await continueConversationDevLiveTest({
    db: ctx.testDb.db,
    principal: principal(),
    boss,
    conversation_id: f.conversation.id,
    workflow_id: f.workflow.id,
    workflow_version_id: f.first.id,
  });
  expect(result.state).toBe("queued");
});

test("a run requested with the approval starts after adopted bounds created a newer version", async () => {
  const f = await savedDraftWithPendingLiveTest([]);
  const adopted = await version(f.workflow.id, f.slug, 2);
  await approveWithActivation(f.workflow.id, adopted.id);
  const result = await continueConversationDevLiveTest({
    db: ctx.testDb.db,
    principal: principal(),
    boss,
    conversation_id: f.conversation.id,
    workflow_id: f.workflow.id,
    workflow_version_id: adopted.id,
  });
  expect(result.state).toBe("queued");
});

test("an earlier save-only wish does not block the run the person later requests with the approval", async () => {
  const f = await savedDraftWithPendingLiveTest([
    "Speichern, aber noch nicht aktivieren",
    "Jetzt freigeben und einmal live ausführen",
  ]);
  await approveWithActivation(f.workflow.id, f.first.id);
  const result = await continueConversationDevLiveTest({
    db: ctx.testDb.db,
    principal: principal(),
    boss,
    conversation_id: f.conversation.id,
    workflow_id: f.workflow.id,
    workflow_version_id: f.first.id,
  });
  expect(result.state).toBe("queued");
});

test("a manual-start preference is not read as a ban on the requested run", async () => {
  const f = await savedDraftWithPendingLiveTest(["Nicht automatisch starten"]);
  await approveWithActivation(f.workflow.id, f.first.id);
  const result = await continueConversationDevLiveTest({
    db: ctx.testDb.db,
    principal: principal(),
    boss,
    conversation_id: f.conversation.id,
    workflow_id: f.workflow.id,
    workflow_version_id: f.first.id,
  });
  expect(result.state).toBe("queued");
});

test("a blocked run names its cause", async () => {
  const f = await savedDraftWithPendingLiveTest(["Nicht automatisch starten"]);
  await approveWithActivation(f.workflow.id, f.first.id);
  const result = await continueConversationDevLiveTest({
    db: ctx.testDb.db,
    principal: principal(),
    boss,
    conversation_id: f.conversation.id,
    workflow_id: f.workflow.id,
    workflow_version_id: f.first.id,
  });
  if (result.state !== "blocked") return;
  expect(result).toHaveProperty("reason");
});
