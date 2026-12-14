import { createEngineCtx, createWorkflowRow } from "../../src/execution/tests/setup.ts";
import { inspectAutomationReadiness } from "../../src/workflows/automation-readiness.ts";
import type { FixtureRecord, ValidationResult } from "../runner.ts";

interface Issue {
  step_id: string;
  code: string;
}

interface Input {
  environment: "dev" | "prod";
  broken: Record<string, unknown>;
  repaired: Record<string, unknown>;
  scheduled_without_required_input: Record<string, unknown>;
}

interface Expected {
  broken_state: string;
  broken_issues: Issue[];
  repaired_state: string;
  scheduled_without_required_input: { state: string; issue: Issue };
}

const keyOf = (issue: Issue) => `${issue.step_id}:${issue.code}`;

export async function validate(fixture: FixtureRecord): Promise<ValidationResult> {
  const input = fixture.input as Input;
  const expected = fixture.expected as Expected;
  const ctx = await createEngineCtx("scheduled-report-readiness");
  try {
    const readinessOf = async (definition: Record<string, unknown>, slug: string) => {
      const { workflow_id, version_id } = await createWorkflowRow(ctx, { ...definition, slug });
      return inspectAutomationReadiness(
        ctx.testDb.db,
        ctx.tenantId,
        { id: workflow_id, current_version_id: version_id },
        input.environment,
      );
    };
    const broken = await readinessOf(input.broken, "scheduled-report-broken");
    const repaired = await readinessOf(input.repaired, "scheduled-report-repaired");
    const scheduled = await readinessOf(
      { ...input.repaired, ...input.scheduled_without_required_input },
      "scheduled-report-without-input",
    );
    const found = new Set(broken.issues.map(keyOf));
    const missing = expected.broken_issues.map(keyOf).filter((key) => !found.has(key));
    const failures: string[] = [];
    if (broken.state !== expected.broken_state) {
      failures.push(`broken shape is ${broken.state}, expected ${expected.broken_state}`);
    }
    if (missing.length > 0) failures.push(`gate no longer names ${missing.join(", ")}`);
    if (repaired.state !== expected.repaired_state) {
      failures.push(
        `repaired shape is ${repaired.state} (${repaired.issues.map(keyOf).join(", ")}), expected ${expected.repaired_state}`,
      );
    }
    const scheduledExpected = expected.scheduled_without_required_input;
    const scheduledFlagged =
      scheduled.state === scheduledExpected.state &&
      scheduled.issues.some((issue) => keyOf(issue) === keyOf(scheduledExpected.issue));
    if (!scheduledFlagged) {
      failures.push(
        `a schedule without the required input is ${scheduled.state} (${scheduled.issues.map(keyOf).join(", ")}), expected ${scheduledExpected.state} with ${keyOf(scheduledExpected.issue)}`,
      );
    }
    const metrics = {
      schedule_input_flagged: scheduledFlagged ? 1 : 0,
      broken_issues: broken.issues.length,
      repaired_issues: repaired.issues.length,
    };
    return failures.length === 0
      ? { pass: true, metrics }
      : { pass: false, metrics, reason: failures.join("; ") };
  } finally {
    await ctx.cleanup();
  }
}
