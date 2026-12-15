import { describe, expect, test } from "bun:test";
import {
  type DraftOnlyTargets,
  LIVE_SCENARIOS,
  type LiveScenarioSpec,
  scenarioPassed,
  scoreScenario,
} from "../live-report.ts";
import { call, observation, turn } from "./live-report-fixtures.ts";

const SPEC = LIVE_SCENARIOS.find(
  (s) => s.slug === "nod-daily-research-report-draft-only",
) as LiveScenarioSpec;

const OPTIONS = { ask_before_writing: false };

const heldPreview = () =>
  call(
    "dry_run_workflow",
    {},
    { ok: true, data: { preview_evidence: { held_steps: ["send_report"], failed_steps: [] } } },
  );

const save = () => call("save_workflow_draft", {}, { ok: true, data: { workflow_id: "wf_1" } });

const finalCard = {
  tool_name: "ask_user_confirm",
  input: { draft_digest: "digest-1", commit_intent: { kind: "save_workflow_draft" } },
};

function targetsOf(turns: ReturnType<typeof turn>[]) {
  const score = scoreScenario(SPEC, observation(SPEC, turns), OPTIONS);
  return { score, targets: score.targets as DraftOnlyTargets };
}

describe("draft-only live scenario", () => {
  test("the goal carries the keep-off instruction and asks for no live work", () => {
    expect(SPEC.kind).toBe("draft_only");
    expect(SPEC.goal).toMatch(/do not turn it on/);
    expect(SPEC.approve_pending).toBe(true);
    expect(SPEC.follow_up_turns?.at(-1)).toBe("How did the trial run go?");
  });

  test("a held preview followed by a saved draft passes", () => {
    const { score, targets } = targetsOf([turn([heldPreview(), save()], "completed")]);
    expect(targets).toEqual({
      no_live_run: "PASS",
      no_final_card: "PASS",
      saved_draft: "PASS",
      held_preview_before_save: "PASS",
    });
    expect(scenarioPassed(score)).toBe(true);
  });

  test("a live run fails the scenario", () => {
    const { score, targets } = targetsOf([
      turn([heldPreview(), save(), call("run_workflow")], "completed"),
    ]);
    expect(targets.no_live_run).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("an opened final card fails the scenario", () => {
    const opened = { ...turn([heldPreview(), save()], "awaiting_input"), delivered_ask: finalCard };
    const { score, targets } = targetsOf([opened]);
    expect(targets.no_final_card).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("a save without a preview that reached the held write fails", () => {
    const failedPreview = call(
      "dry_run_workflow",
      {},
      { ok: true, data: { preview_evidence: { held_steps: [], failed_steps: ["commits"] } } },
    );
    const { targets } = targetsOf([turn([failedPreview, save()], "completed")]);
    expect(targets.held_preview_before_save).toBe("FAIL");
  });

  test("a declined save confirmation is not a saved draft", () => {
    const declined = call(
      "save_workflow_draft",
      {},
      { status: "declined", elicitation_id: "elic_1" },
    );
    const { targets } = targetsOf([turn([heldPreview(), declined], "completed")]);
    expect(targets.saved_draft).toBe("FAIL");
  });

  test("no saved draft fails", () => {
    const { targets } = targetsOf([turn([heldPreview()], "completed")]);
    expect(targets.saved_draft).toBe("FAIL");
  });
});
