import { describe, expect, test } from "bun:test";
import {
  fromAnyStatus,
  fromConnector,
  fromConversation,
  fromExecution,
  fromPlaybook,
  fromTaskRun,
  fromTurn,
  isBusyState,
  isOpenState,
  STATUS_ICON,
  STATUS_STATES,
  STATUS_TONE,
  STATUS_WORDS,
  type StatusState,
} from "@ui/lib/status-vocabulary";

describe("one status vocabulary", () => {
  test("seven states, each with a tone, an icon and a word in both languages", () => {
    expect(STATUS_STATES).toEqual([
      "preparing",
      "running",
      "you",
      "service",
      "done",
      "failed",
      "stopped",
    ]);
    expect(STATUS_TONE).toEqual({
      preparing: "info",
      running: "info",
      you: "accent",
      service: "warn",
      done: "ok",
      failed: "error",
      stopped: "neutral",
    });
    for (const state of STATUS_STATES) expect(STATUS_ICON[state]).toBeDefined();
    expect(Object.keys(STATUS_WORDS.de)).toEqual([...STATUS_STATES]);
    expect(new Set(Object.values(STATUS_WORDS.de)).size).toBe(STATUS_STATES.length);
    expect(STATUS_WORDS.de.running).not.toBe(STATUS_WORDS.en.running);
    expect(STATUS_WORDS.de).toMatchObject({
      preparing: "Bereitet vor",
      you: "Wartet auf dich",
      service: "Wartet auf einen Dienst",
      done: "Fertig",
      failed: "Fehlgeschlagen",
      stopped: "Gestoppt",
    });
    expect(STATUS_WORDS.en).toEqual({
      preparing: "Preparing",
      running: "Running",
      you: "Waiting for you",
      service: "Waiting on a service",
      done: "Done",
      failed: "Failed",
      stopped: "Stopped",
    });
  });

  test("workflow runs", () => {
    const table: Record<string, StatusState> = {
      queued: "preparing",
      pending: "preparing",
      running: "running",
      waiting_for_device: "service",
      waiting_for_mcp_task: "service",
      waiting_budget: "service",
      uncertain: "service",
      succeeded: "done",
      completed: "done",
      failed: "failed",
      timed_out: "failed",
      aborted: "stopped",
      cancelled: "stopped",
    };
    for (const [status, state] of Object.entries(table)) expect(fromExecution(status)).toBe(state);
    expect(fromExecution("RUNNING")).toBe("running");
    expect(fromExecution("something_new")).toBeNull();
    expect(fromExecution(null)).toBeNull();
  });

  test("task runs: who a waiting run waits for decides the state, a result waits for you", () => {
    expect(fromTaskRun("running")).toBe("running");
    expect(fromTaskRun("waiting")).toBe("you");
    expect(fromTaskRun("waiting", "you")).toBe("you");
    expect(fromTaskRun("waiting", "budget")).toBe("service");
    expect(fromTaskRun("waiting", "ai_access")).toBe("service");
    expect(fromTaskRun("sleeping")).toBe("service");
    expect(fromTaskRun("result_ready")).toBe("you");
    expect(fromTaskRun("completed")).toBe("done");
    expect(fromTaskRun("failed")).toBe("failed");
    expect(fromTaskRun("aborted")).toBe("stopped");
    expect(fromTaskRun("paused")).toBeNull();
  });

  test("conversations, playbooks and Connectors", () => {
    expect(fromConversation("awaiting_input")).toBe("you");
    expect(fromConversation("committed")).toBe("done");
    expect(fromConversation("abandoned")).toBe("stopped");
    expect(fromConversation("stale")).toBe("stopped");
    expect(fromPlaybook("in_progress")).toBe("running");
    expect(fromPlaybook("waiting")).toBe("you");
    expect(fromPlaybook("blocked")).toBe("failed");
    expect(fromPlaybook("completed")).toBe("done");
    expect(fromPlaybook("cancelled")).toBe("stopped");
    expect(fromConnector("ok")).toBe("done");
    expect(fromConnector("degraded")).toBe("service");
    expect(fromConnector("needs_reauth")).toBe("you");
    expect(fromConnector("needs_update")).toBe("failed");
  });

  test("chat turns", () => {
    expect(fromTurn("pending")).toBe("preparing");
    expect(fromTurn("preparing")).toBe("preparing");
    expect(fromTurn("composing")).toBe("running");
    expect(fromTurn("tool")).toBe("running");
    expect(fromTurn("writing")).toBe("running");
    expect(fromTurn("retry")).toBe("service");
    expect(fromTurn("question")).toBe("you");
    expect(fromTurn("approval")).toBe("you");
    expect(fromTurn("error")).toBe("failed");
  });

  test("open and busy states", () => {
    expect(STATUS_STATES.filter(isOpenState)).toEqual(["preparing", "running", "you", "service"]);
    expect(STATUS_STATES.filter(isBusyState)).toEqual(["preparing", "running", "service"]);
    expect(fromAnyStatus("waiting_for_device")).toBe("service");
    expect(fromAnyStatus("result_ready")).toBe("you");
    expect(fromAnyStatus("draft")).toBeNull();
  });
});
