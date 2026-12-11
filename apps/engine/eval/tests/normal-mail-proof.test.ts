import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { LIVE_SCENARIOS, scoreScenario } from "../live-report.ts";
import { call, observation, turn } from "./live-report-fixtures.ts";

test("only the first successful held mail preview can bind its execution receipt", () => {
  const spec = LIVE_SCENARIOS.find((s) => s.slug === "droplet-specs-email")!;
  const execution = randomUUID();
  const evidence = { held_steps: ["send"], failed_steps: [] };
  const normal = {
    auto_committed: false,
    save_required: true,
    dry_run_summary: { execution_id: execution },
    preview_evidence: evidence,
  };
  const score = (...outputs: unknown[]) => {
    const calls = outputs.map((output) => call("dry_run_workflow", {}, output));
    return scoreScenario(spec, observation(spec, [turn(calls, "completed")]), {
      ask_before_writing: false,
      firstMailPreviewPassed: (id) => id === execution,
    }).first_preview_content_pass;
  };
  expect(score(normal)).toBe(true);
  for (const invalid of [
    { ...normal, auto_committed: true },
    { ...normal, auto_committed: undefined },
    { ...normal, save_required: false },
    { ...normal, sensitive_test_run: { status: "failed", content_withheld: true } },
    { ...normal, sensitive_test_run: null },
    { ...normal, error_code: "failed" },
    { ...normal, dry_run_summary: {}, execution_id: execution },
    { ...normal, dry_run_summary: { execution_id: randomUUID() } },
    ...[[], ["send", "again"], [null], [""]].map((held_steps) => ({
      ...normal,
      preview_evidence: { ...evidence, held_steps },
    })),
    { ...normal, preview_evidence: { held_steps: ["send"] } },
    { ...normal, preview_evidence: { ...evidence, failed_steps: ["fetch"] } },
    { ok: false, data: normal },
  ]) {
    expect(score(invalid, normal)).toBe(false);
  }
});
