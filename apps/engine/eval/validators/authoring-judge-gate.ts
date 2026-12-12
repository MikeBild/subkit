import { dryRunWorkflowTool } from "../../src/conversations/tools/dry-run-workflow.ts";
import type { DraftDocument } from "../../src/conversations/types.ts";
import { getMockProvider } from "../../src/llm/mock-provider.ts";
import type { FixtureRecord, ValidationResult } from "../runner.ts";
import { Checks, withAuthoringEvalEnv } from "./shared/authoring-env.ts";

interface Verdict {
  verdict: string;
  reason: string;
  missing: string[];
}

interface Input {
  goal: string;
  wrong_expression: string;
  correct_expression: string;
  empty_name_marker: string;
  failed_verdict: Verdict;
  passing_verdict: Verdict;
}

interface JudgeEnvelope {
  auto_committed?: boolean;
  judge?: { verdict: string; reason: string; missing?: string[] };
}

function previewableDraft(slug: string, goal: string, expression: string): DraftDocument {
  return {
    workflow: {
      name: slug,
      slug,
      goal,
      steps: [{ id: "shape-email", kind: "transform", language: "javascript", expression }],
    },
  } as unknown as DraftDocument;
}

export async function validate(fixture: FixtureRecord): Promise<ValidationResult> {
  const input = fixture.input as Input;
  return withAuthoringEvalEnv("judge_gate", async (env) => {
    getMockProvider().generateOverrides.judge = (last: string) =>
      last.includes(input.empty_name_marker) ? input.failed_verdict : input.passing_verdict;

    const c = new Checks();

    const wrongCtx = env.makeToolCtx(
      previewableDraft("eval-judge-advises", input.goal, input.wrong_expression),
    );
    const advised = await dryRunWorkflowTool.execute(wrongCtx, { input: null });
    c.check(advised.ok === true, "a judge mismatch must not block the green preview");
    const advisedData = advised.data as JudgeEnvelope;
    c.check(advisedData.auto_committed === true, "a judge mismatch must not stop the auto-commit");
    c.check(
      advisedData.judge?.verdict === input.failed_verdict.verdict,
      `judge verdict is ${String(advisedData.judge?.verdict)}, expected ${input.failed_verdict.verdict}`,
    );
    c.check(
      JSON.stringify(advisedData.judge?.missing) === JSON.stringify(input.failed_verdict.missing),
      "missing items did not ride the result",
    );
    c.check(
      (wrongCtx.current().latest_preview?.warnings ?? []).some(
        (w) => w.code === "judge_goal_mismatch",
      ),
      "judge_goal_mismatch hint missing from the preview",
    );
    c.check(
      wrongCtx.current().latest_preview?.requires_repair !== true,
      "a judge mismatch must not put the preview on the repair path",
    );

    const rightCtx = {
      ...env.makeToolCtx(
        previewableDraft("eval-judge-passes", input.goal, input.correct_expression),
      ),
    };
    const committed = await dryRunWorkflowTool.execute(rightCtx, { input: null });
    c.check(committed.ok === true, "correct-content preview did not come back green");
    const committedData = committed.data as JudgeEnvelope;
    c.check(
      committedData.auto_committed === true,
      "correct-content green preview did not auto-commit",
    );
    c.check(
      committedData.judge?.verdict === input.passing_verdict.verdict,
      `passing verdict is ${String(committedData.judge?.verdict)}, expected ${input.passing_verdict.verdict}`,
    );

    if (c.failed) return { pass: false, reason: c.failed };
    return { pass: true };
  });
}
