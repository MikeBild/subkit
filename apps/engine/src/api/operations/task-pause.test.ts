import { describe, expect, test } from "bun:test";
import { pauseAnswer, resumeAnswer } from "./task-pause.ts";

const ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const RUN = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f10";
const paused = { id: ID, name: "Weekly report", paused_at: "2031-01-01T08:00:00.000Z" };
const active = { ...paused, paused_at: null };

describe("the answers of pause_task and resume_task", () => {
  test("pausing says what no longer starts and that the standing permission stays", () => {
    const answer = pauseAnswer(paused, false);
    expect(answer).toMatchObject({
      task_id: ID,
      name: "Weekly report",
      paused: true,
      changed: true,
      cockpit_path: `/cockpit/tasks/${ID}`,
    });
    expect(answer.message).toContain("No run starts");
    expect(answer.message).toContain("standing permission");
  });

  test("pausing a paused task and resuming an active one say that nothing changed", () => {
    expect(pauseAnswer(paused, true)).toMatchObject({
      paused: true,
      changed: false,
      message: "This task was already paused. Nothing changed.",
    });
    expect(resumeAnswer(active, false, null)).toMatchObject({
      paused: false,
      changed: false,
      message: "This task was not paused. Nothing changed.",
    });
  });

  test("resuming names the state of the open run as it is", () => {
    expect(resumeAnswer(active, true, null).message).toBe(
      "The task is active again. It has no open run.",
    );
    expect(resumeAnswer(active, true, { id: RUN, state: "running" })).toMatchObject({
      paused: false,
      changed: true,
      run: { task_run_id: RUN, state: "running" },
      message: "The task is active again. Its open run continues.",
    });
    expect(resumeAnswer(active, true, { id: RUN, state: "sleeping" }).message).toBe(
      "The task is active again. The state of its run is sleeping.",
    );
    expect(resumeAnswer(active, true, { id: RUN, state: "failed" }).message).toBe(
      "The task is active again. The state of its run is failed.",
    );
  });
});
