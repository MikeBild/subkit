import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { conversationElicitations, conversations, tenants } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import type { RunResult } from "../../../execution/types.ts";
import type { WorkflowDef } from "../../../workflows/types.ts";

const judged: Array<{ goal: string | null; goal_confirmed?: boolean }> = [];

mock.module("../../preview-judge-gate.ts", () => ({
  runPreviewJudgeGate: async (p: { goal: string | null; goal_confirmed?: boolean }) => {
    judged.push(
      p.goal_confirmed === undefined
        ? { goal: p.goal }
        : { goal: p.goal, goal_confirmed: p.goal_confirmed },
    );
    return {
      judgeOutcome: null,
      judgeBlocked: false,
      nextJudgeBreaker: undefined,
      warning: null,
      doneSignal: null,
    };
  },
}));

const { judgePreview } = await import("./judge.ts");

let testDb: TestDb;
let tenantId: string;
let conversationId: string;

const authoredGoal = "Offene Issues von skorfmann/durableflow auflisten, ohne Pull Requests";

beforeAll(async () => {
  testDb = await createTestDb("judge-goal-freshness");
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({ slug: "judge-goal-freshness", display_name: "Judge goal freshness" })
    .returning();
  if (!tenant) throw new Error("tenant insert failed");
  tenantId = tenant.id;
  const [conversation] = await testDb.db
    .insert(conversations)
    .values({ tenant_id: tenantId, status: "active" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("conversation insert failed");
  conversationId = conversation.id;
  await testDb.db.insert(conversationElicitations).values({
    tenant_id: tenantId,
    conversation_id: conversationId,
    tool_name: "ask_user_choice",
    summary: "Issues und Pull Requests",
    input: {
      question: "Sollen Pull Requests mit in die Liste?",
      options: [
        { value: "issues_only", label: "Nur Issues, ohne Pull Requests" },
        { value: "split", label: "Issues und Pull Requests getrennt" },
      ],
    },
    output: { value: "split" },
    status: "resolved",
  });
});

afterAll(async () => {
  await testDb?.cleanup();
});

test("the preview is judged against the requirement the person chose after authoring", async () => {
  const draft = {
    name: "GitHub open issues",
    slug: "github-open-issues",
    goal: authoredGoal,
    spec: {
      goal: authoredGoal,
      inputs: [],
      outputs: [],
      delivery: null,
      conventions_applied: [],
      evidence: [],
      open_questions: [],
      origin: "chat" as const,
    },
    steps: [
      {
        id: "result",
        kind: "transform",
        expression: "return { issues: [], pull_requests: [] };",
      },
    ],
  };
  const definition = { name: draft.name, slug: draft.slug, steps: draft.steps } as WorkflowDef;
  const env = {
    ctx: {
      tenant_id: tenantId,
      conversation_id: conversationId,
      db: testDb.db,
      getDraft: () => ({ workflow: draft, state: {} }),
    },
    draft,
    steps: draft.steps,
    signal: undefined,
  } as unknown as Parameters<typeof judgePreview>[0];
  await judgePreview(
    env,
    { steps: [], output: { issues: [], pull_requests: [] }, warnings: [] } as unknown as RunResult,
    definition,
    [],
  );
  const [call] = judged;
  expect(call).toBeDefined();
  const reflectsAnswer = call?.goal?.includes("Issues und Pull Requests getrennt") === true;
  const staleGoalStillBinding = call?.goal === authoredGoal && call?.goal_confirmed === true;
  expect(staleGoalStillBinding).toBe(false);
  expect(reflectsAnswer || call?.goal_confirmed === false).toBe(true);
});
