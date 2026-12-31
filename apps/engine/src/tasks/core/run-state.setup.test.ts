import { describe, expect, test } from "bun:test";
import type { TaskPlaybookFacts } from "./plan-instance.ts";
import {
  decideTaskRunState,
  type TaskRunDecision,
  type TaskRunObservation,
  type TaskRunProgress,
} from "./run-state.ts";

const NOW = new Date("2026-11-19T08:00:00.000Z");
const TURN = "00000000-0000-4000-8000-0000000000b1";
const PERSON = "00000000-0000-4000-8000-0000000000c1";
const at = (offset: number) => new Date(NOW.getTime() + offset);

function playbook(overrides: Partial<TaskPlaybookFacts> = {}): TaskPlaybookFacts {
  return {
    status: "in_progress",
    revision: 3,
    intact: true,
    result_confirmed: false,
    awaiting_result_confirmation: false,
    progress_marks: [],
    ...overrides,
  };
}

function observation(overrides: Partial<TaskRunObservation> = {}): TaskRunObservation {
  return {
    conversation_status: "active",
    pending_elicitation: null,
    playbook: playbook(),
    requested_check_at: null,
    turn_id: TURN,
    turn_seq: null,
    turn_driver: "task",
    turn_failure: null,
    turn_interrupted: false,
    human_input_since_last_turn: false,
    progress_marks: ["ready:1", "result:b"],
    result_confirmed_by: null,
    result_rejected: false,
    ...overrides,
  };
}

function run(overrides: Partial<TaskRunProgress> = {}): TaskRunProgress {
  return {
    turns_used: 4,
    no_progress_count: 0,
    last_playbook_revision: 2,
    progress_marks: ["ready:1"],
    last_seen_turn_seq: 3,
    rejected_playbook_revision: null,
    deadline_at: at(60_000),
    ...overrides,
  };
}

const LIMITS = { max_turns: 20 };

function decide(
  o: Partial<TaskRunObservation> = {},
  r: Partial<TaskRunProgress> = {},
  limits = LIMITS,
): TaskRunDecision {
  return decideTaskRunState(observation(o), run(r), limits, NOW);
}

function outcome(decision: TaskRunDecision) {
  const { state, waiting_reason, next_check_at, sleep_reason, enqueue, failure_code } = decision;
  return { state, waiting_reason, next_check_at, sleep_reason, enqueue, failure_code };
}

const settled = (state: TaskRunDecision["state"], extra: Partial<TaskRunDecision> = {}) => ({
  state,
  waiting_reason: null,
  next_check_at: null,
  sleep_reason: null,
  enqueue: false,
  failure_code: null,
  ...extra,
});

const failure = (code: string, retry_at: Date | null = null) => ({ code, retry_at });
const confirmed = playbook({ status: "completed", result_confirmed: true });

describe("decideTaskRunState: a confirmed setup carries later runs", () => {
  const BASIS = "00000000-0000-4000-8000-0000000000d1";
  const ready = playbook({ status: "in_progress", awaiting_result_confirmation: true });
  const prepared = playbook({ status: "prepared" });

  test("all steps done and the setup confirmed before: the run completes without a person", () => {
    const decision = decide({ playbook: ready, result_basis_run_id: BASIS });
    expect(outcome(decision)).toEqual(settled("completed"));
    expect(decision.result_basis_run_id).toBe(BASIS);
  });

  test("a prepared playbook of a confirmed setup completes the same way", () => {
    expect(decide({ playbook: prepared, result_basis_run_id: BASIS })).toMatchObject({
      state: "completed",
      result_basis_run_id: BASIS,
      enqueue: false,
    });
  });

  test("the first result of a setup still waits for a person", () => {
    for (const basis of [{ result_basis_run_id: null }, {}]) {
      const decision = decide({ playbook: ready, ...basis });
      expect(outcome(decision)).toEqual(settled("result_ready"));
      expect(decision.result_basis_run_id).toBeNull();
    }
  });

  test("a result the person sent back is never taken over, in this turn or for this revision", () => {
    expect(
      decide({ playbook: ready, result_basis_run_id: BASIS, result_rejected: true }).state,
    ).not.toBe("completed");
    expect(
      decide({ playbook: ready, result_basis_run_id: BASIS }, { rejected_playbook_revision: 3 })
        .state,
    ).not.toBe("completed");
  });

  test("a result built on a refused connector goes to the person", () => {
    expect(
      outcome(
        decide({ playbook: ready, result_basis_run_id: BASIS, connector_access_failed: true }),
      ),
    ).toEqual(settled("result_ready"));
  });

  test("open work is not cut short: the run goes on until every step is done", () => {
    const decision = decide({ playbook: playbook(), result_basis_run_id: BASIS });
    expect(decision.state).toBe("running");
    expect(decision.result_basis_run_id).toBeNull();
  });

  test("a question of the run still reaches the person", () => {
    expect(
      outcome(
        decide({
          playbook: playbook(),
          pending_elicitation: "question",
          result_basis_run_id: BASIS,
        }),
      ),
    ).toEqual(settled("waiting", { waiting_reason: "question" }));
  });

  test("failures stay failures even when the setup was confirmed", () => {
    expect(
      decide({
        playbook: playbook(),
        turn_failure: failure("tool_failed"),
        result_basis_run_id: BASIS,
      }).state,
    ).toBe("failed");
    expect(
      decide({ playbook: playbook({ intact: false }), result_basis_run_id: BASIS }),
    ).toMatchObject({ state: "failed", failure_code: "playbook_tampered" });
    expect(decide({ conversation_status: "missing", result_basis_run_id: BASIS })).toMatchObject({
      state: "failed",
      failure_code: "conversation_closed",
    });
    expect(
      decide({ playbook: playbook({ status: "cancelled" }), result_basis_run_id: BASIS }),
    ).toMatchObject({ state: "failed", failure_code: "playbook_cancelled" });
  });

  test("a person's own confirmation stays a person's confirmation", () => {
    const decision = decide({
      playbook: confirmed,
      result_confirmed_by: PERSON,
      result_basis_run_id: BASIS,
    });
    expect(decision.state).toBe("completed");
    expect(decision.result_basis_run_id).toBeNull();
  });
});
