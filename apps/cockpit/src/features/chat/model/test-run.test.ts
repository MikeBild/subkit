import { expect, test } from "bun:test";
import type { ToolPart } from "@/components/ai-elements/tool";
import { chatSensitiveTestRun } from "./test-run";

const summary = {
  status: "succeeded",
  duration_ms: 42,
  content_withheld: true,
  steps: [
    {
      id: "read",
      kind: "request",
      status: "succeeded",
      duration_ms: 30,
      held: false,
      pagination: { strategy: "link", pages: 3, items: 120, complete: false, truncated: true },
    },
    { id: "shape", kind: "transform", status: "succeeded", duration_ms: 2, held: false },
    { id: "send", kind: "request", status: "succeeded", duration_ms: 0, held: true },
  ],
  counts: { total: 3, succeeded: 2, failed: 0, held: 1 },
  validation: "passed",
  output_schema: "passed",
  output: { names: { type: "array", length: 120 } },
  note: "Content is withheld because this workflow is sensitive.",
};

const part = (output: unknown, toolName = "dry_run_workflow", state = "output-available") =>
  ({ type: "dynamic-tool", toolName, toolCallId: "run", state, input: {}, output }) as ToolPart;

test("a sensitive test run reads status, step counts, reads and checks", () => {
  for (const output of [
    { ok: true, data: { sensitive_test_run: summary } },
    { sensitive_test_run: summary },
  ])
    expect(chatSensitiveTestRun(part(output))).toEqual({
      succeeded: true,
      warned: false,
      steps: { total: 3, succeeded: 2, failed: 0, held: 1, skipped: 0, acceptedErrors: 0 },
      reads: [{ step: "read", items: 120, complete: false }],
      checks: "passed",
      executionId: null,
    });
});

test("a failed run or failed check is reported as failed", () => {
  const failed = {
    ...summary,
    status: "failed",
    validation: "failed",
    counts: { total: 3, succeeded: 1, failed: 1, held: 1 },
  };
  expect(chatSensitiveTestRun(part({ ok: false, data: { sensitive_test_run: failed } }))).toEqual({
    succeeded: false,
    warned: false,
    steps: { total: 3, succeeded: 1, failed: 1, held: 1, skipped: 0, acceptedErrors: 0 },
    reads: [{ step: "read", items: 120, complete: false }],
    checks: "failed",
    executionId: null,
  });
  expect(
    chatSensitiveTestRun(
      part({ data: { sensitive_test_run: { ...summary, output_schema: "failed" } } }),
    )?.checks,
  ).toBe("failed");
});

test("a failed run reloaded from history as a tool error still shows the card", () => {
  const failed = {
    ...summary,
    status: "failed",
    counts: { total: 3, succeeded: 1, failed: 1, held: 1 },
  };
  expect(
    chatSensitiveTestRun(
      part({ ok: false, data: { sensitive_test_run: failed } }, undefined, "output-error"),
    ),
  ).toEqual({
    succeeded: false,
    warned: false,
    steps: { total: 3, succeeded: 1, failed: 1, held: 1, skipped: 0, acceptedErrors: 0 },
    reads: [{ step: "read", items: 120, complete: false }],
    checks: "passed",
    executionId: null,
  });
});

test("the test run carries its execution so the Cockpit can open it", () => {
  expect(
    chatSensitiveTestRun(part({ data: { execution_id: "run-7", sensitive_test_run: summary } }))
      ?.executionId,
  ).toBe("run-7");
});

test("undefined checks are not claimed as passed", () => {
  expect(
    chatSensitiveTestRun(
      part({
        data: {
          sensitive_test_run: { ...summary, validation: "not_defined", output_schema: "not_run" },
        },
      }),
    )?.checks,
  ).toBe("none");
});

test("other tools, ordinary previews and pending calls are not sensitive test runs", () => {
  expect(
    chatSensitiveTestRun(part({ data: { sensitive_test_run: summary } }, "run_workflow")),
  ).toBe(null);
  expect(chatSensitiveTestRun(part({ data: { step_trace: [] } }))).toBe(null);
  expect(
    chatSensitiveTestRun(
      part({ data: { sensitive_test_run: summary } }, undefined, "input-available"),
    ),
  ).toBe(null);
  expect(
    chatSensitiveTestRun(part({ data: { sensitive_test_run: { status: "succeeded" } } })),
  ).toBe(null);
});

test("skipped steps and accepted error answers are counted; such a run is not called green", () => {
  const run = chatSensitiveTestRun(
    part({
      data: {
        sensitive_test_run: {
          ...summary,
          counts: {
            total: 17,
            succeeded: 12,
            failed: 0,
            held: 1,
            skipped: 4,
            accepted_non_2xx: 1,
          },
        },
      },
    }),
  );
  expect(run?.steps).toEqual({
    total: 17,
    succeeded: 12,
    failed: 0,
    held: 1,
    skipped: 4,
    acceptedErrors: 1,
  });
  expect(run?.succeeded).toBe(false);
  expect(run?.warned).toBe(true);
});
