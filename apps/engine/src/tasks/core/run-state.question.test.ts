import { describe, expect, test } from "bun:test";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import type { TaskPlaybookFacts } from "./plan-instance.ts";
import {
  decideTaskRunState,
  effectiveDeadline,
  type TaskRunDecision,
  type TaskRunObservation,
  type TaskRunProgress,
  waitsOnAnswer,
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

describe("a run that waits on a question", () => {
  test("waits for the person while the run is within its limits", () => {
    for (const kind of ["question", "approval"] as const)
      expect(
        outcome(
          decide(
            { pending_elicitation: kind, requested_check_at: at(5000) },
            { no_progress_count: 5 },
          ),
        ),
      ).toEqual({ state: "waiting", waiting_reason: kind, failure_code: null, enqueue: false });
  });

  test("ends under the limit code once the deadline or the round limit is reached", () => {
    const failed = (failure_code: TaskRunDecision["failure_code"]): Outcome => ({
      state: "failed",
      waiting_reason: null,
      failure_code,
      enqueue: false,
    });
    for (const kind of ["question", "approval"] as const) {
      expect(outcome(decide({ pending_elicitation: kind }, { deadline_at: at(-1) }))).toEqual(
        failed("deadline_exceeded"),
      );
      expect(outcome(decide({ pending_elicitation: kind }, { deadline_at: NOW }))).toEqual(
        failed("deadline_exceeded"),
      );
      expect(outcome(decide({ pending_elicitation: kind }, { turns_used: 25 }))).toEqual(
        failed("turn_limit_reached"),
      );
      expect(decide({ pending_elicitation: kind }, { deadline_at: at(1) }).state).toBe("waiting");
    }
  });

  test("ends under its own code when the question expired, before any limit", () => {
    const expired: Outcome = {
      state: "failed",
      waiting_reason: null,
      failure_code: "question_expired",
      enqueue: false,
    };
    expect(outcome(decide({ pending_elicitation: "question_expired" }))).toEqual(expired);
    expect(
      outcome(
        decide(
          { pending_elicitation: "question_expired", turn_interrupted: true },
          { turns_used: 99, deadline_at: at(-1) },
        ),
      ),
    ).toEqual(expired);
  });

  test("a delivered result still comes first", () => {
    expect(
      decide({
        pending_elicitation: "question_expired",
        playbook: playbook({ awaiting_result_confirmation: true }),
      }).state,
    ).toBe("result_ready");
  });
});

describe("the deadline rests while a run waits on an answer", () => {
  const asked = at(-10 * 60_000);

  test("an answer after the old deadline lets the run go on", () => {
    const late = { deadline_at: at(-5 * 60_000), person_wait_since: asked };
    expect(decide({ pending_elicitation: "question" }, late).state).toBe("waiting");
    expect(decide({ human_input_since_last_turn: true }, late).state).toBe("running");
    expect(
      decide({ human_input_since_last_turn: true }, { ...late, turns_used: 20 }),
    ).toMatchObject({ state: "failed", failure_code: "turn_limit_reached" });
    expect(effectiveDeadline({ ...late }, NOW)).toEqual(at(5 * 60_000));
  });

  test("the next planned start ends the wait, but never before the old deadline", () => {
    const pending = { pending_elicitation: "question" } as const;
    const decideAt = (deadline: number, next: number | null) =>
      decide(
        { ...pending, next_start_at: next === null ? null : at(next) },
        { deadline_at: at(deadline), person_wait_since: asked },
      );
    expect(decideAt(-60_000, 0)).toMatchObject({
      state: "failed",
      failure_code: "question_expired",
    });
    expect(decideAt(-60_000, 1).state).toBe("waiting");
    expect(decideAt(60_000, -1).state).toBe("waiting");
    expect(decideAt(-60_000, null).state).toBe("waiting");
  });
});

test("only a waiting run with a question or an approval waits on an answer", () => {
  expect(waitsOnAnswer({ state: "waiting", waiting_reason: "question" })).toBe(true);
  expect(waitsOnAnswer({ state: "waiting", waiting_reason: "approval" })).toBe(true);
  expect(waitsOnAnswer({ state: "waiting", waiting_reason: null })).toBe(false);
  expect(waitsOnAnswer({ state: "running", waiting_reason: "question" })).toBe(false);
});
