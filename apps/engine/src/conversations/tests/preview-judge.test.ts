import { describe, expect, test } from "bun:test";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { WorkflowDefSchema } from "../../workflows/types.ts";
import { SPEC_GOAL_GUIDANCE } from "../authoring-spec.ts";
import { withWorkflowDraft } from "../authoring-state/index.ts";
import { workflowDefinitionFingerprint } from "../preview-judge.ts";
import { runPreviewJudgeGate } from "../preview-judge-gate.ts";
import { dryRunWorkflowTool } from "../tools/dry-run-workflow.ts";
import type { DraftDocument } from "../types.ts";
import {
  ctx,
  GOAL,
  type JudgeEnvelope,
  makeCtx,
  usePreviewJudgeSetup,
  uuid,
} from "./preview-judge-fixtures.ts";

usePreviewJudgeSetup();

function wrongContentDraft(slug: string, goal: string | null): DraftDocument {
  return {
    workflow: {
      name: slug,
      slug,
      ...(goal ? { goal } : {}),
      steps: [
        {
          id: "shape-email",
          kind: "transform",
          language: "javascript",
          expression: `return { html: "<p>Project: ()</p>", projects: [{ name: "" }] };`,
        },
      ],
    },
    // biome-ignore lint/suspicious/noExplicitAny: minimal fixture
  } as any;
}

const FAILED_VERDICT = {
  verdict: "failed" as const,
  reason: "Project names are empty and droplet specs are absent from the previewed email.",
  missing: ["project names are empty strings", "droplet specs (CPU/memory/disk) absent"],
};

describe("preview judge · dry_run_workflow wiring", () => {
  test("wrong-content fixture: a failed verdict is advice, the draft still saves and the verdict rides the result", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-advises", GOAL));

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope;
    expect(data.auto_committed).toBe(true);
    expect(data.judge?.verdict).toBe("failed");
    expect(data.judge?.missing).toEqual(FAILED_VERDICT.missing);
    const warning = toolCtx
      .current()
      .latest_preview?.warnings?.find((w) => w.code === "judge_goal_mismatch");
    expect(warning?.message).toContain("project names are empty strings");
    expect(warning?.message).toContain("not a block");
    expect(toolCtx.current().latest_preview?.requires_repair).toBeUndefined();
  });

  test("passing fixture requires an explicit save when the person asks before writing", async () => {
    getMockProvider().generateOverrides.judge = () => ({
      verdict: "passes",
      reason: "Output contains project names and droplet specs.",
      missing: [],
    });
    const toolCtx = makeCtx(wrongContentDraft("judge-passes", GOAL), {
      ask_before_writing: true,
    });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope;
    expect(data.auto_committed).toBe(false);
    expect((data as { save_required?: boolean }).save_required).toBe(true);
    expect(data.next_best_actions).toEqual(["save_workflow_draft"]);
    expect(data.judge?.verdict).toBe("passes");
  });

  test("passing fixture commits and an unchanged re-run is idempotent", async () => {
    getMockProvider().generateOverrides.judge = () => ({
      verdict: "passes",
      reason: "Output contains project names and droplet specs.",
      missing: [],
    });
    const toolCtx = makeCtx(wrongContentDraft("judge-passes-idempotent", GOAL), {});

    const first = await dryRunWorkflowTool.execute(toolCtx, { input: null });
    expect(first.ok).toBe(true);
    const firstData = first.data as JudgeEnvelope & {
      workflow_id?: string;
      version_changed?: boolean;
    };
    expect(firstData.auto_committed).toBe(true);
    expect(firstData.version_changed).toBe(true);
    expect(first.committed_workflow_id).toBe(firstData.workflow_id);

    const second = await dryRunWorkflowTool.execute(toolCtx, { input: null });
    expect(second.ok).toBe(true);
    const secondData = second.data as JudgeEnvelope & {
      already_persisted?: boolean;
      version_changed?: boolean;
      workflow_id?: string;
    };
    expect(secondData.already_persisted).toBe(true);
    expect(secondData.auto_committed).toBe(false);
    expect(secondData.version_changed).toBe(false);
    expect(secondData.workflow_id).toBe(firstData.workflow_id);
    expect(second.committed_workflow_id).toBeUndefined();
  });

  test("goal absent: judge skipped with no_goal, green preview is NOT auto-committed", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-no-goal", null), { ask_before_writing: true });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope;
    expect(data.auto_committed).toBe(false);
    expect((data as { save_required?: boolean }).save_required).toBe(true);
    expect((data as { next_best_actions?: string[] }).next_best_actions).toEqual([
      "save_workflow_draft",
    ]);
    expect(data.judge).toEqual({
      verdict: "skipped",
      reason: "no_goal",
      next_action: SPEC_GOAL_GUIDANCE,
    });
    expect(getMockProvider().calls.filter((c) => c.flow === "judge").length).toBe(0);
  });

  test("a backgrounded MCP surface keeps the explicit save gate when the person asks before writing", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-unattended-mcp", null), {
      surface: "mcp",
      ask_before_writing: true,
    });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope & { save_required?: boolean };
    expect(data.auto_committed).toBe(false);
    expect(data.save_required).toBe(true);
    expect(data.next_best_actions).toEqual(["save_workflow_draft"]);
    expect(data.judge).toEqual({
      verdict: "skipped",
      reason: "no_goal",
      next_action: SPEC_GOAL_GUIDANCE,
    });
    expect(getMockProvider().calls.filter((c) => c.flow === "judge").length).toBe(0);
  });

  test("a request not to save keeps a green auto-mode preview unsaved", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-do-not-save", null), {});
    toolCtx.recentUserMessage = "Prüfe ihn mit einer Vorschau, speichere ihn aber nicht.";

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope & {
      next_best_actions?: string[];
      save_required?: boolean;
    };
    expect(data.auto_committed).toBe(false);
    expect(data.save_required).not.toBe(true);
    expect(data.next_best_actions).toEqual([]);
    expect(result.committed_workflow_id).toBeUndefined();
  });

  test("UNATTENDED: green + no-goal preview AUTO-COMMITS", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-unattended-auto", null), {});

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope & { save_required?: boolean };
    expect(data.auto_committed).toBe(true);
    expect(data.save_required).toBeUndefined();
    expect(data.judge).toEqual({
      verdict: "skipped",
      reason: "no_goal",
      next_action: SPEC_GOAL_GUIDANCE,
    });
  });

  test("UNATTENDED: a failed verdict is advice too and the green preview auto-commits", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-unattended-advises", GOAL), {
      surface: "mcp",
    });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope;
    expect(data.auto_committed).toBe(true);
    expect(data.judge?.verdict).toBe("failed");
    expect(toolCtx.current().latest_preview?.requires_repair).toBeUndefined();
  });

  test("ATTENDED (sk_interactive): green + no-goal preview is UNCHANGED — defers to explicit save", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-attended-nogoal", null), {
      ask_before_writing: true,
      surface: "sk_interactive",
    });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope & { save_required?: boolean };
    expect(data.auto_committed).toBe(false);
    expect(data.save_required).toBe(true);
    expect(data.next_best_actions).toEqual(["save_workflow_draft"]);
    expect(data.judge).toEqual({
      verdict: "skipped",
      reason: "no_goal",
      next_action: SPEC_GOAL_GUIDANCE,
    });
  });

  test("judge infrastructure error, human present: skipped with judge_unavailable and NOT auto-committed", async () => {
    getMockProvider().generateOverrides.judge = () => {
      throw new Error("provider exploded");
    };
    const toolCtx = makeCtx(wrongContentDraft("judge-infra-error", GOAL), {
      ask_before_writing: true,
    });

    const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });

    expect(result.ok).toBe(true);
    const data = result.data as JudgeEnvelope;
    expect(data.auto_committed).toBe(false);
    expect(data.judge).toEqual({ verdict: "skipped", reason: "judge_unavailable" });
  });

  test("memoized verdict on an unchanged re-preview makes ZERO judge LLM calls", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const toolCtx = makeCtx(wrongContentDraft("judge-memo", GOAL));

    await dryRunWorkflowTool.execute(toolCtx, { input: null });
    const callsAfterFirst = getMockProvider().calls.filter((c) => c.flow === "judge").length;
    expect(callsAfterFirst).toBe(1);

    const second = await dryRunWorkflowTool.execute(toolCtx, { input: null });
    const callsAfterSecond = getMockProvider().calls.filter((c) => c.flow === "judge").length;
    expect(callsAfterSecond).toBe(1);
    expect((second.data as JudgeEnvelope).judge?.verdict).toBe("failed");
  });

  test("a changed spec resets the memo and re-judges an unchanged definition", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const base = wrongContentDraft("judge-spec-memo", GOAL);
    const spec = {
      goal: GOAL,
      inputs: [],
      outputs: [{ name: "html" }],
      delivery: null,
      conventions_applied: [],
      evidence: [],
      open_questions: [],
      origin: "chat" as const,
    };
    const toolCtx = makeCtx({ ...base, workflow: { ...base.workflow, spec } });

    await dryRunWorkflowTool.execute(toolCtx, { input: null });
    expect(getMockProvider().calls.filter((c) => c.flow === "judge")).toHaveLength(1);

    await toolCtx.setDraft(
      withWorkflowDraft(toolCtx.current(), {
        ...toolCtx.current().workflow,
        spec: { ...spec, outputs: [{ name: "html" }, { name: "projects" }] },
      }),
    );
    expect(toolCtx.current().state?.judge_breaker ?? null).toBeNull();

    await dryRunWorkflowTool.execute(toolCtx, { input: null });
    const judgeCalls = getMockProvider().calls.filter((c) => c.flow === "judge");
    expect(judgeCalls).toHaveLength(2);
    expect(JSON.stringify(judgeCalls[1])).toContain("output `projects`");
  });

  test("a memoized verdict is not reused once the definition carries a spec", async () => {
    getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
    const definition = WorkflowDefSchema.parse({
      name: "judge-spec-fingerprint",
      slug: "judge-spec-fingerprint",
      steps: [{ id: "shape", kind: "transform", language: "javascript", expression: "return 1;" }],
    });
    const gate = await runPreviewJudgeGate({
      tenant_id: ctx.tenant_id,
      conversation_id: uuid(),
      db: ctx.testDb.db,
      goal: GOAL,
      spec: {
        goal: GOAL,
        inputs: [],
        outputs: [{ name: "html" }],
        delivery: null,
        conventions_applied: [],
        evidence: [],
        open_questions: [],
        origin: "chat",
      },
      definition,
      steps: definition.steps as unknown as Array<Record<string, unknown>>,
      run_steps: [],
      prior_breaker: {
        blocks_since_commit: 0,
        last_verdict: {
          fingerprint: workflowDefinitionFingerprint(definition),
          verdict: "passes",
          reason: "memo",
          missing: [],
        },
      },
    });
    expect(gate.judgeOutcome?.verdict).toBe("failed");
    expect(getMockProvider().calls.filter((c) => c.flow === "judge")).toHaveLength(1);
  });
});

test("AC-6: a clarified current goal invalidates a verdict for the same definition", async () => {
  const definition = WorkflowDefSchema.parse({
    name: "watcher",
    steps: [{ id: "result", kind: "transform", expression: "return [];" }],
  });
  const params = {
    tenant_id: ctx.tenant_id,
    conversation_id: uuid(),
    db: ctx.testDb.db,
    definition,
    steps: definition.steps as unknown as Array<Record<string, unknown>>,
    run_steps: [],
    final_output: [],
    prior_breaker: null,
  };
  getMockProvider().generateOverrides.judge = () => FAILED_VERDICT;
  const first = await runPreviewJudgeGate({ ...params, goal: "Output the raw body" });
  getMockProvider().generateOverrides.judge = () => ({
    verdict: "passes",
    reason: "No new matches today",
    missing: [],
  });
  const next = await runPreviewJudgeGate({
    ...params,
    goal: "Watch for new listings; notify only when matches exist",
    prior_breaker: first.nextJudgeBreaker ?? null,
  });
  expect(next.judgeOutcome?.verdict).toBe("passes");
  const calls = getMockProvider().calls.filter((c) => c.flow === "judge");
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(calls[1])).toContain("Watch for new listings");
  expect(JSON.stringify(calls[1])).not.toContain("Output the raw body");
  await runPreviewJudgeGate({
    ...params,
    goal: "Watch for new listings; notify only when matches exist",
    prior_breaker: next.nextJudgeBreaker ?? null,
  });
  expect(getMockProvider().calls.filter((c) => c.flow === "judge")).toHaveLength(2);
});

test("AC-6: the judge receives the declared watcher policy with current acceptance criteria", async () => {
  getMockProvider().generateOverrides.judge = () => ({
    verdict: "passes",
    reason: "No new matches",
    missing: [],
  });
  const base = wrongContentDraft("watcher-preview", "Watch for new listings");
  base.workflow.empty_result_ok = true;
  const toolCtx = makeCtx(base);
  await dryRunWorkflowTool.execute(toolCtx, { input: null });
  const calls = getMockProvider().calls.filter((c) => c.flow === "judge");
  expect(calls).toHaveLength(1);
  expect(JSON.stringify(calls[0])).toContain("empty_result_ok: true");
});

test("AC-6: the full preview carries watcher policy to transform execution", async () => {
  getMockProvider().generateOverrides.judge = () => ({
    verdict: "passes",
    reason: "No new matches",
    missing: [],
  });
  const draft = wrongContentDraft("watcher-empty-runtime", "Watch for new listings");
  draft.workflow.empty_result_ok = true;
  draft.workflow.steps = [
    { id: "source", kind: "transform", expression: "return [{id: 1}];" },
    { id: "matches", kind: "transform", expression: "return [];" },
  ];
  const toolCtx = makeCtx(draft);
  const result = await dryRunWorkflowTool.execute(toolCtx, { input: null });
  expect(result.ok).toBe(true);
  expect((result.data as JudgeEnvelope).judge?.verdict).toBe("passes");
  expect(
    toolCtx
      .current()
      .latest_preview?.warnings?.some((w) => w.code === "transform_empty_extraction") ?? false,
  ).toBe(false);
});
