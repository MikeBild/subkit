import { describe, expect, test } from "bun:test";
import type { TaskRunMarker } from "../../types.ts";
import { TASK_RUN_UNTRUSTED_CONTENT_NOTE, taskRunNotes } from "./task-run-guard.ts";

const marker: TaskRunMarker = {
  task_id: "44444444-5555-4666-8777-888888888888",
  task_run_id: "55555555-6666-4777-8888-999999999999",
  environment: "prod",
  workflow_ids: [],
  connector_ids: [],
  web_search: false,
};

describe("task run notes", () => {
  test("every run reads results as data", () => {
    expect(taskRunNotes(marker)).toEqual([TASK_RUN_UNTRUSTED_CONTENT_NOTE]);
  });

  test("a run with web search learns to carry on when the model offers none", () => {
    const notes = taskRunNotes({ ...marker, web_search: true });
    expect(notes).toHaveLength(2);
    expect(notes[1]).toContain("no web_search tool is offered");
    expect(notes[1]).toContain("Do not ask the person for other sources");
    expect(notes[1]).toContain("name in the result each planned source you could not check");
  });

  test("a scheduled run asks only when it cannot go on without the answer", () => {
    const notes = taskRunNotes({ ...marker, unattended: true });
    expect(notes).toHaveLength(2);
    expect(notes[1]).toContain("Nobody is watching this run");
    expect(notes[1]).toContain("cannot go on at all without the answer");
  });

  test("a sealed run gets no web search note", () => {
    expect(taskRunNotes({ ...marker, web_search: true, sealed: true })).toEqual([
      TASK_RUN_UNTRUSTED_CONTENT_NOTE,
    ]);
  });
});
