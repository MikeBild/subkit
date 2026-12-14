import { describe, expect, test } from "bun:test";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import type { TaskPlaybookFacts } from "./plan-instance.ts";
import {
  decideTaskRunState,
  type TaskRunDecision,
  type TaskRunObservation,
  type TaskRunProgress,
} from "./run-state.ts";

const NOW = new Date(FROZEN_NOW);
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

function decide(
  o: Partial<TaskRunObservation> = {},
  r: Partial<TaskRunProgress> = {},
): TaskRunDecision {
  return decideTaskRunState(
    {
      conversation_status: "active",
      pending_elicitation: null,
      playbook: playbook(),
      requested_check_at: null,
      turn_id: null,
      turn_seq: null,
      turn_driver: "task",
      turn_failure: null,
      turn_interrupted: false,
      human_input_since_last_turn: false,
      progress_marks: [],
      result_confirmed_by: null,
      result_rejected: false,
      ...o,
    },
    {
      turns_used: 4,
      no_progress_count: 0,
      last_playbook_revision: 3,
      progress_marks: [],
      last_seen_turn_seq: 3,
      rejected_playbook_revision: null,
      deadline_at: at(60_000),
      ...r,
    },
    { max_turns: 20 },
    NOW,
  );
}

type Outcome = Pick<TaskRunDecision, "state" | "waiting_reason" | "failure_code" | "enqueue">;

const outcome = ({ state, waiting_reason, failure_code, enqueue }: TaskRunDecision): Outcome => ({
  state,
  waiting_reason,
  failure_code,
  enqueue,
});

const failure = (code: string) => ({ code, retry_at: null });
const failed = (failure_code: TaskRunDecision["failure_code"]): Outcome => ({
  state: "failed",
  waiting_reason: null,
  failure_code,
  enqueue: false,
});
const WAITS = [
  ["llm_spend_limit_reached", "budget"],
  ["ai_access_missing", "ai_access"],
] as const;

describe("a run that waits for AI budget or AI access", () => {
  test("waits while the run is within its limits", () => {
    for (const [code, waiting_reason] of WAITS)
      expect(
        outcome(
          decide(
            { turn_id: "turn", turn_seq: 4, turn_failure: failure(code) },
            { deadline_at: at(1), turns_used: 19 },
          ),
        ),
      ).toEqual({ state: "waiting", waiting_reason, failure_code: null, enqueue: false });
  });

  test("a failure before the model does not count as a round", () => {
    for (const [code] of WAITS)
      expect(
        decide({ turn_id: "turn", turn_seq: 4, turn_failure: failure(code) }, { turns_used: 19 })
          .turns_used,
      ).toBe(19);
  });

  test("ends under the limit code once the deadline or the round limit is reached", () => {
    for (const [code] of WAITS) {
      const o = { turn_id: "turn", turn_seq: 4, turn_failure: failure(code) };
      expect(outcome(decide(o, { deadline_at: at(-1) }))).toEqual(failed("deadline_exceeded"));
      expect(outcome(decide(o, { deadline_at: NOW }))).toEqual(failed("deadline_exceeded"));
      expect(outcome(decide(o, { turns_used: 20 }))).toEqual(failed("turn_limit_reached"));
    }
  });

  test("a sweep without a new turn ends a run that outlived its deadline", () => {
    expect(outcome(decide({}, { deadline_at: at(-1) }))).toEqual(failed("deadline_exceeded"));
  });

  test("a delivered result still comes first", () => {
    expect(
      decide(
        {
          turn_failure: failure("llm_spend_limit_reached"),
          playbook: playbook({ awaiting_result_confirmation: true }),
        },
        { deadline_at: at(-1) },
      ).state,
    ).toBe("result_ready");
  });
});
