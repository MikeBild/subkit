import { afterAll, beforeAll, expect, test } from "bun:test";
import fixture from "../../../eval/fixtures/authoring-scheduled-report-readiness.json";
import {
  createEngineCtx,
  createWorkflowRow,
  type EngineTestCtx,
} from "../../execution/tests/setup.ts";
import { inspectAutomationReadiness } from "../automation-readiness.ts";

let ctx: EngineTestCtx;

beforeAll(async () => {
  ctx = await createEngineCtx("scheduled-report-readiness-test");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function readinessOf(definition: unknown, slug: string) {
  const { workflow_id, version_id } = await createWorkflowRow(ctx, {
    ...(definition as Record<string, unknown>),
    slug,
  });
  return inspectAutomationReadiness(
    ctx.testDb.db,
    ctx.tenantId,
    { id: workflow_id, current_version_id: version_id },
    "prod",
  );
}

test("the report as first saved names every blocking step with a repairable code", async () => {
  const readiness = await readinessOf(fixture.input.broken, "report-as-first-saved");
  expect(readiness.state).toBe("repair_required");
  for (const issue of fixture.expected.broken_issues) {
    expect(readiness.issues).toContainEqual(issue);
    expect(readiness.repair_guidance.map((entry) => entry.step_id)).toContain(issue.step_id);
  }
});

test("the repaired report is approvable for repeated runs", async () => {
  const readiness = await readinessOf(fixture.input.repaired, "report-repaired");
  expect(readiness.state).toBe("eligible");
  expect(readiness.issues).toEqual([]);
});

test("a declared schedule that can never supply the required input is not approvable", async () => {
  const readiness = await readinessOf(
    { ...fixture.input.repaired, ...fixture.input.scheduled_without_required_input },
    "report-scheduled-without-input",
  );
  expect(readiness.state).toBe("repair_required");
  expect(readiness.issues).toContainEqual(fixture.expected.scheduled_without_required_input.issue);
  const guidance = readiness.repair_guidance.find((entry) => entry.step_id === "trigger");
  expect(guidance?.instruction).toContain("`$input.recipient`");
  expect(guidance?.instruction).toContain("drop it from `required`");
});

test("an optional recipient with a default keeps the scheduled report approvable", async () => {
  const readiness = await readinessOf(
    {
      ...fixture.input.repaired,
      trigger: fixture.input.scheduled_without_required_input.trigger,
      input_schema: {
        type: "object",
        properties: { recipient: { type: "string", default: "owner@example.test" } },
      },
    },
    "report-scheduled-with-default",
  );
  expect(readiness.state).toBe("eligible");
});
