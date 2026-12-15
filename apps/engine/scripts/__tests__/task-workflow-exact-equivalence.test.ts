import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { input } from "../../../../packages/shared/src/workflow-automation.test-helpers.ts";
import * as workflow from "../../../../packages/shared/src/workflow-automation.ts";
import * as timing from "../../src/tasks/core/run-state.ts";
import {
  type MutationEquivalent,
  readMutationEquivalentManifest,
} from "../audit/mutation-floor.ts";

const repo = resolve(import.meta.dir, "../../../..");
const manifest = readMutationEquivalentManifest(
  JSON.parse(readFileSync(join(repo, "apps/engine/.mutation-equivalents.json"), "utf8")),
  repo,
);
if ("error" in manifest) throw new Error(manifest.error);
const binding = (file: string, original: string): MutationEquivalent => {
  const entries = manifest.equivalents.filter(
    (entry) => entry.file === file && entry.original === original,
  );
  expect(entries).toHaveLength(1);
  return entries[0]!;
};

// Bundle the real entry and dependencies, replacing only the registered source span.
// No production file is written, and no dependency or exported caller is mocked.
async function substituted<T>(
  entry: MutationEquivalent,
  replacement = entry.replacement,
): Promise<T> {
  const path = join(repo, entry.file);
  const source = readFileSync(path, "utf8");
  expect(createHash("sha256").update(source).digest("hex")).toBe(entry.source_sha256);
  const offset = ({ line, column }: { line: number; column: number }) =>
    source
      .split("\n")
      .slice(0, line - 1)
      .reduce((sum, text) => sum + text.length + 1, 0) +
    column -
    1;
  const start = offset(entry.location.start);
  const end = offset(entry.location.end);
  expect(source.slice(start, end)).toBe(entry.original);
  const built = await Bun.build({
    entrypoints: [path],
    target: "bun",
    plugins: [
      {
        name: "exact-equivalence-test",
        setup(build) {
          build.onLoad({ filter: /\.ts$/ }, (args) =>
            args.path === path
              ? {
                  contents: source.slice(0, start) + replacement + source.slice(end),
                  loader: "ts",
                  resolveDir: dirname(path),
                }
              : undefined,
          );
        },
      },
    ],
  });
  expect(built.success).toBe(true);
  const code = await built.outputs[0]!.text();
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const now = new Date("2026-12-01T12:00:00.000Z");
const at = (offset: number) => new Date(now.getTime() + offset);
const offsets = [-1, 0, 1, 59_999, 60_000, 60_001];
const observation = (kind: "retry" | "check", offset: number): timing.TaskRunObservation => ({
  conversation_status: "active",
  pending_elicitation: null,
  playbook: {
    status: "in_progress",
    revision: 3,
    intact: true,
    result_confirmed: false,
    awaiting_result_confirmation: false,
    progress_marks: [],
  },
  requested_check_at: kind === "check" ? at(offset) : null,
  turn_id: "turn",
  turn_seq: 4,
  turn_driver: "task",
  turn_failure: kind === "retry" ? { code: "rate_limited", retry_at: at(offset) } : null,
  turn_interrupted: false,
  human_input_since_last_turn: false,
  progress_marks: ["ready:1"],
  result_confirmed_by: null,
  result_rejected: false,
});
const run: timing.TaskRunProgress = {
  turns_used: 4,
  no_progress_count: 0,
  last_playbook_revision: 3,
  progress_marks: ["ready:1"],
  last_seen_turn_seq: 3,
  rejected_playbook_revision: null,
  deadline_at: at(60_000),
};
const decide = (module: typeof timing, kind: "retry" | "check", offset: number) =>
  module.decideTaskRunState(observation(kind, offset), run, { max_turns: 20 }, now);

for (const [original, control, changes] of [
  ["at > now", "at < now", 9],
  ["earliest < deadline", "earliest > deadline", 8],
] as const) {
  test(`task timing preserves every decision field for ${original}, but rejects a reversed clamp`, async () => {
    const entry = binding("apps/engine/src/tasks/core/run-state.ts", original);
    const exact = await substituted<typeof timing>(entry);
    const wrong = await substituted<typeof timing>(entry, control);
    let changed = 0;
    for (const kind of ["retry", "check"] as const) {
      for (const [index, offset] of offsets.entries()) {
        const baseline = decide(timing, kind, offset);
        const sleeping = kind === "retry" || offset > 0;
        const expectedTime = [0, 0, 1, 59_999, 60_000, 60_000][index]!;
        expect(baseline).toEqual({
          state: sleeping ? "sleeping" : "running",
          waiting_reason: null,
          next_check_at: sleeping ? at(expectedTime) : null,
          sleep_reason: sleeping
            ? kind === "retry"
              ? "provider_throttled"
              : "check_requested"
            : null,
          enqueue: !sleeping,
          failure_code: null,
          turns_used: 5,
          no_progress_count: kind === "check" && offset > 0 ? 0 : 1,
          last_playbook_revision: 3,
          progress_marks: ["ready:1"],
          last_seen_turn_seq: 4,
          turn_seen: true,
        });
        expect(decide(exact, kind, offset)).toEqual(baseline);
        if (
          decide(wrong, kind, offset).next_check_at?.getTime() !== baseline.next_check_at?.getTime()
        )
          changed++;
      }
    }
    expect(changed).toBe(changes);
    // Equality changes Date identity, not the instant stored by tasks/service/runs.ts.
    const equality = original === "at > now" ? 0 : 60_000;
    const baseline = decide(timing, "retry", equality).next_check_at;
    const mutated = decide(exact, "retry", equality).next_check_at;
    expect(mutated?.getTime()).toBe(baseline?.getTime());
    expect(mutated).not.toBe(baseline);
  });
}

test("workflow fallback preserves the complete caller result for ten codes; a recognized fallback changes nullish repairs", async () => {
  const entry = binding("packages/shared/src/workflow-automation.ts", '""');
  const exact = await substituted<typeof workflow>(entry);
  const wrong = await substituted<typeof workflow>(entry, '"no_scope"');
  const codes = [
    undefined,
    null,
    "",
    "unrelated",
    "Stryker was here!",
    "no_boundary",
    "no_scope",
    "pagination_unbounded",
    "pagination_without_boundary",
    "boundary_contradicted_by_history",
  ];
  let changed = 0;
  for (const [index, code] of codes.entries()) {
    // null is a legacy wire input outside the current optional-string type.
    const diagnosis = {
      code,
      subject: { step_id: "send" },
      remedy_kind: "author",
    } as workflow.GateDiagnosis;
    const fixture = input({ diagnosis: { is_current: true, diagnoses: [diagnosis] } });
    const proposable = index >= 5;
    expect(workflow.limitsProposable(diagnosis)).toBe(proposable);
    expect(exact.limitsProposable(diagnosis)).toBe(proposable);
    const baseline = workflow.automationState(fixture);
    expect(baseline.state).toBe("repair");
    expect(baseline.primaryAction).toEqual({
      kind: "repair",
      via: proposable ? "limits" : "chat",
      stepId: "send",
    });
    expect(exact.automationState(fixture)).toEqual(baseline);
    if (code == null) {
      expect(wrong.limitsProposable(diagnosis)).toBe(true);
      expect(wrong.automationState(fixture).primaryAction).toEqual({
        kind: "repair",
        via: "limits",
        stepId: "send",
      });
      expect(wrong.automationState(fixture)).not.toEqual(baseline);
      changed++;
    } else {
      expect(wrong.limitsProposable(diagnosis)).toBe(proposable);
      expect(wrong.automationState(fixture)).toEqual(baseline);
    }
  }
  expect(changed).toBe(2);
});
