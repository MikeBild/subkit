import { finalCardNotes } from "../../src/conversations/final-run-open.ts";
import { dryRunWorkflowTool } from "../../src/conversations/tools/dry-run-workflow.ts";
import type { DraftDocument } from "../../src/conversations/types.ts";
import { getMockProvider } from "../../src/llm/mock-provider.ts";
import type { FixtureRecord, ValidationResult } from "../runner.ts";
import { Checks, withAuthoringEvalEnv } from "./shared/authoring-env.ts";

interface Input {
  goal: string;
  expression: string;
  failed_verdict: { verdict: string; reason: string; missing: string[] };
  runs: number;
}

interface JudgeEnvelope {
  auto_committed?: boolean;
  judge?: { verdict: string; missing?: string[] };
}

function wrongDraft(input: Input): DraftDocument {
  return {
    workflow: {
      name: "eval-judge-advisory-card",
      slug: "eval-judge-advisory-card",
      goal: input.goal,
      steps: [
        {
          id: "shape-email",
          kind: "transform",
          language: "javascript",
          expression: input.expression,
        },
      ],
    },
  } as unknown as DraftDocument;
}

export async function validate(fixture: FixtureRecord): Promise<ValidationResult> {
  const input = fixture.input as Input;
  return withAuthoringEvalEnv("judge_advisory_card", async (env) => {
    getMockProvider().generateOverrides.judge = () => input.failed_verdict;
    const c = new Checks();
    const ctx = env.makeToolCtx(wrongDraft(input));

    for (let run = 1; run <= input.runs; run += 1) {
      const result = await dryRunWorkflowTool.execute(ctx, { input: null });
      const data = result.data as JudgeEnvelope;
      c.check(result.ok === true, `run ${run}: a failed verdict must not block the green preview`);
      c.check(
        run === 1
          ? data.auto_committed === true
          : ctx.current().latest_preview?.requires_repair !== true,
        `run ${run}: a failed verdict must not stop the save`,
      );
      c.check(
        data.judge?.verdict === input.failed_verdict.verdict,
        `run ${run}: verdict is ${String(data.judge?.verdict)}, expected ${input.failed_verdict.verdict}`,
      );
      c.check(
        JSON.stringify(data.judge?.missing) === JSON.stringify(input.failed_verdict.missing),
        `run ${run}: the missing items were dropped from the result`,
      );
      c.check(
        (ctx.current().latest_preview?.warnings ?? []).some(
          (warning) => warning.code === "judge_goal_mismatch",
        ),
        `run ${run}: the judge_goal_mismatch warning was dropped from the preview`,
      );
    }

    c.check(
      finalCardNotes(env.tenant_id, ctx.current()).judge === "gap",
      "the final card built from this draft does not carry the judge warning",
    );

    if (c.failed) return { pass: false, reason: c.failed };
    return { pass: true };
  });
}
