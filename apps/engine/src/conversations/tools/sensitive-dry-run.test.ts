import { expect, test } from "bun:test";
import type { RunResult } from "../../execution/types.ts";
import { sensitiveTestRunSummary } from "./sensitive-dry-run.ts";

const run: RunResult = {
  execution_id: "00000000-0000-4000-8000-0000000005e2",
  status: "succeeded",
  output: null,
  error: null,
  steps: [
    {
      step_key: "loop",
      step_index: 0,
      kind: "for_each",
      status: "succeeded",
      duration_ms: 40,
      retry_count: 0,
      error: null,
    },
    ...[0, 1, 2, 3].map((index) => ({
      step_key: `loop[${index}]`,
      step_index: 0,
      kind: "request",
      status: "succeeded" as const,
      duration_ms: 35,
      retry_count: 0,
      error: null,
      held: true as const,
    })),
  ],
};

test("the run duration is the measured wall-clock time, not the sum of step durations", () => {
  const summary = sensitiveTestRunSummary(run, 42);
  expect(summary.duration_ms).toBe(42);
  expect(summary.counts).toEqual({
    total: 5,
    succeeded: 1,
    failed: 0,
    held: 4,
    skipped: 0,
    accepted_non_2xx: 0,
  });
});

test("skipped steps and an accepted 404 are counted, so a green trial run is not overstated", () => {
  const step = (key: string, patch: Partial<RunResult["steps"][number]>) => ({
    step_key: key,
    step_index: 0,
    kind: "request",
    status: "succeeded" as const,
    duration_ms: 5,
    retry_count: 0,
    error: null,
    ...patch,
  });
  const summary = sensitiveTestRunSummary(
    {
      ...run,
      steps: [
        step("commits", { request_meta: { status: 404 } as never }),
        step("profile", { request_meta: { status: 200 } as never }),
        step("send", { held: true }),
        step("final", {
          kind: "transform",
          status: "skipped",
          error: { code: "skipped_dependency_held" } as never,
        }),
      ],
    },
    10,
  );
  expect(summary.counts).toEqual({
    total: 4,
    succeeded: 2,
    failed: 0,
    held: 1,
    skipped: 1,
    accepted_non_2xx: 1,
  });
  expect(summary.steps[0]?.accepted_status_class).toBe("4xx");
  expect(summary.steps[1]).not.toHaveProperty("accepted_status_class");
});
