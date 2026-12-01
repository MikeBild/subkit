import { describe, expect, test } from "bun:test";
import { type ResumeFacts, type ResumeStep, resumeDecision } from "../core/resume.ts";
import { persistedBranchEnvelope } from "../run/parallel.ts";
import type { RunStepOutcome } from "../step-runner.ts";

const parallel: ResumeStep = {
  id: "parallel",
  kind: "parallel",
  for_each: false,
  secret_outputs: false,
  on_error: undefined,
};

function facts(over: Partial<ResumeFacts>): ResumeFacts {
  return {
    status: "running",
    heartbeat_age_ms: 301_000,
    lease_ms: 300_000,
    sensitive: false,
    held: false,
    child: false,
    unsaved: false,
    direct: false,
    device: false,
    steps: [parallel],
    rows: [],
    ...over,
  };
}

describe("parallel crash recovery", () => {
  test("does not resume a container whose branch aggregate was not persisted", () => {
    for (const row of [
      {
        step_key: "parallel",
        status: "succeeded" as const,
        write_dispatched: false,
        container_output_complete: false,
      },
      {
        step_key: "parallel",
        status: "succeeded" as const,
        write_dispatched: false,
        container_output_complete: false,
      },
    ]) {
      expect(resumeDecision(facts({ rows: [row] }))).toEqual({
        kind: "not_resumable",
        reason: "container_step",
        interrupted_writes: [],
      });
    }
  });

  test("persists the branch envelope from the redacted step result", () => {
    const outcome: RunStepOutcome = {
      result: {
        status: "succeeded",
        retry_count: 0,
        duration_ms: 1,
        output: { access_token: "***REDACTED:secret_output***", expires_in: 3600 },
      },
      scope_value: { access_token: "live-token-for-next-step", expires_in: 3600 },
    };
    expect(persistedBranchEnvelope(outcome)).toEqual({
      data: { access_token: "***REDACTED:secret_output***", expires_in: 3600 },
      duration_ms: 1,
      error: null,
    });
  });
});
