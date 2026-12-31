import { describe, expect, test } from "bun:test";
import { workflowJsonDigest } from "../../workflows/canonical-json.ts";
import {
  TASK_RUN_ACTING_TOOLS,
  taskPlaybookProgressMarks,
  taskRunCallMarks,
  taskRunConnectorAccessFailed,
  taskRunProgress,
  taskRunToolCallActs,
} from "./progress.ts";

describe("taskPlaybookProgressMarks", () => {
  test.each([
    [{ ready_steps: 0, fresh_evidence_ids: [], results: [] }, []],
    [{ ready_steps: 1, fresh_evidence_ids: [], results: [] }, ["ready:1"]],
    [{ ready_steps: 3, fresh_evidence_ids: [], results: [] }, ["ready:1", "ready:2", "ready:3"]],
    [
      { ready_steps: 0, fresh_evidence_ids: ["e1", "e2"], results: [] },
      ["evidence:e1", "evidence:e2"],
    ],
    [
      { ready_steps: 0, fresh_evidence_ids: [], results: ["Done.", ""] },
      [`result:${workflowJsonDigest("Done.")}`, `result:${workflowJsonDigest("")}`],
    ],
    [
      { ready_steps: 1, fresh_evidence_ids: ["e1"], results: ["Done."] },
      ["ready:1", "evidence:e1", `result:${workflowJsonDigest("Done.")}`],
    ],
  ])("%j -> %j", (playbook, expected) => {
    expect(taskPlaybookProgressMarks(playbook)).toEqual(expected);
  });

  test("a result is named by its content, not by its text", () => {
    const [mark] = taskPlaybookProgressMarks({
      ready_steps: 0,
      fresh_evidence_ids: [],
      results: ["x".repeat(5_000)],
    });
    expect(mark).toBe(`result:${workflowJsonDigest("x".repeat(5_000))}`);
    expect(mark).toHaveLength("result:".length + 64);
  });
});

describe("taskRunConnectorAccessFailed", () => {
  const call = (connector_id: string, status: number) => ({
    id: `${connector_id}-${status}`,
    tool: "call_connector",
    outcome: "ok",
    status,
    connector_id,
  });
  test.each([
    ["no call", [], false],
    ["the last answer was a refusal", [call("a", 200), call("a", 401)], true],
    ["a later call got through", [call("a", 503), call("a", 200)], false],
    ["another connector stayed broken", [call("a", 500), call("b", 200)], true],
    ["a throttled call", [call("a", 429)], true],
    ["a missing record is an answer", [call("a", 404)], false],
  ])("%s", (_label, calls, failed) => {
    expect(taskRunConnectorAccessFailed(calls)).toBe(failed);
  });

  test("a refused call is no progress", () => {
    expect(taskRunCallMarks([call("a", 403), call("b", 200)])).toEqual(["call:b-200"]);
  });
});

describe("taskRunToolCallActs", () => {
  test.each([
    ["wf_weather", "ok", true],
    ["wf_", "ok", true],
    ["run_workflow", "ok", true],
    ["call_connector", "ok", true],
    ["probe_connector", "ok", true],
    ["wf_weather", "error", false],
    ["call_connector", "denied", false],
    ["run_workflow", null, false],
    ["update_playbook", "ok", false],
    ["inspect_playbook", "ok", false],
    ["ask_user_confirm", "ok", false],
    ["get_execution", "ok", false],
    ["xwf_weather", "ok", false],
  ] as const)("%s with outcome %p acts: %p", (tool, outcome, acts) => {
    expect(taskRunToolCallActs({ tool, outcome })).toBe(acts);
  });

  test("the acting tools run a bound workflow or connector, or change something on the device", () => {
    expect([...TASK_RUN_ACTING_TOOLS]).toEqual([
      "run_workflow",
      "call_connector",
      "probe_connector",
      "browser_open",
      "browser_press",
      "browser_fill",
      "computer_press",
      "computer_select",
      "computer_set_value",
      "computer_type",
      "computer_key",
      "files_write",
      "files_mkdir",
      "files_move",
      "files_trash",
    ]);
    expect(taskRunToolCallActs({ tool: "files_trash", outcome: "ok" })).toBe(true);
    expect(taskRunToolCallActs({ tool: "browser_snapshot", outcome: "ok" })).toBe(false);
  });
});

describe("taskRunCallMarks", () => {
  test("every acting call is its own mark, in the order given; other calls leave none", () => {
    expect(taskRunCallMarks([])).toEqual([]);
    expect(
      taskRunCallMarks([
        { id: "1", tool: "inspect_playbook", outcome: "ok" },
        { id: "2", tool: "wf_weather", outcome: "ok" },
        { id: "3", tool: "wf_weather", outcome: "ok" },
        { id: "4", tool: "call_connector", outcome: "error" },
        { id: "5", tool: "call_connector", outcome: "ok" },
      ]),
    ).toEqual(["call:2", "call:3", "call:5"]);
  });
});

describe("taskRunProgress", () => {
  test.each([
    [[], [], [], false],
    [[], ["ready:1"], ["ready:1"], true],
    [["ready:1"], [], ["ready:1"], false],
    [["ready:1"], ["ready:1"], ["ready:1"], false],
    [["ready:1", "result:a"], ["result:a", "ready:1"], ["ready:1", "result:a"], false],
    [["ready:1", "result:a"], ["result:b"], ["ready:1", "result:a", "result:b"], true],
    [["result:a"], ["result:b", "result:b"], ["result:a", "result:b"], true],
    [["result:a", "result:a"], ["result:a"], ["result:a"], false],
    [["call:1"], ["call:1", "call:2"], ["call:1", "call:2"], true],
  ] as const)("seen %j, observed %j", (seen, observed, marks, progressed) => {
    expect(taskRunProgress(seen, observed)).toEqual({ progress_marks: [...marks], progressed });
  });
});
