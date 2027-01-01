import { describe, expect, test } from "bun:test";
import { EXECUTION_STATUSES, isTerminalExecutionStatus } from "./status.ts";
import { stopAnswer, stopOutcome } from "./stop-answer.ts";

const ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";

describe("what a stop did", () => {
  test("a requested stop is done once the run is aborted, until then it is under way", () => {
    expect(stopOutcome(true, "aborted")).toBe("stopped");
    expect(stopOutcome(true, "running")).toBe("stopping");
    expect(stopOutcome(true, "waiting_for_mcp_task")).toBe("stopping");
  });

  test("a run that ended by itself in the meantime is not reported as stopped", () => {
    for (const status of ["succeeded", "failed", "timed_out"] as const)
      expect(stopOutcome(true, status)).toBe("finished_first");
  });

  test("a call that requested nothing changed nothing", () => {
    for (const status of EXECUTION_STATUSES) {
      expect(stopOutcome(false, status)).toBe(
        isTerminalExecutionStatus(status) ? "already_finished" : "already_stopping",
      );
      expect(stopAnswer(ID, false, status).changed).toBe(false);
    }
  });
});

describe("the answer of abort_execution", () => {
  test("AC-3: every answer says that steps which already ran are not undone", () => {
    for (const applied of [true, false])
      for (const status of EXECUTION_STATUSES) {
        const { message } = stopAnswer(ID, applied, status);
        expect(message).toEndWith("Steps that already ran are not undone.");
        expect(message).not.toMatch(/revers|rolled back|reverted/i);
      }
  });

  test("AC-2: a finished run is named as finished, with its state", () => {
    expect(stopAnswer(ID, false, "succeeded")).toEqual({
      execution_id: ID,
      outcome: "already_finished",
      status: "succeeded",
      changed: false,
      message:
        "This run had already finished (succeeded). Nothing changed. Steps that already ran are not undone.",
    });
  });

  test("a second stop says that the run is already stopping", () => {
    expect(stopAnswer(ID, false, "running").message).toStartWith("This run is already stopping.");
  });
});
