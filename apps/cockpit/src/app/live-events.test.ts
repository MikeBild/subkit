import { describe, expect, test } from "bun:test";
import { liveFrameKind, statusAfterStreamEnd } from "./live-events";
import { keysForEvent } from "./live-invalidation";

describe("frames of the live stream", () => {
  test("hello, heartbeat and the shutdown notice are told apart from changes", () => {
    expect(liveFrameKind("hello")).toBe("hello");
    expect(liveFrameKind("ping")).toBe("ping");
    expect(liveFrameKind("server.shutdown")).toBe("shutdown");
    expect(liveFrameKind("connector.auth_failed")).toBe("change");
  });

  test("a stopping engine shows as offline, a dropped connection as reconnecting", () => {
    expect(statusAfterStreamEnd(true)).toBe("offline");
    expect(statusAfterStreamEnd(false)).toBe("reconnecting");
  });

  test("the shutdown notice refreshes nothing", () => {
    expect(keysForEvent("server.shutdown")).toEqual([]);
  });

  test("a task-run change refreshes its conversation, the conversation list and the top bar", () => {
    const keys = keysForEvent("task_run.waiting").map((key) => JSON.stringify(key));
    for (const key of [["conversation"], ["conversations"], ["tasks"], ["attention"]])
      expect(keys).toContain(JSON.stringify(key));
  });

  test("an intake item change refreshes the inbox and the attention badge", () => {
    const keys = keysForEvent("intake.item_changed").map((key) => JSON.stringify(key));
    for (const key of [["intake"], ["attention"]]) expect(keys).toContain(JSON.stringify(key));
  });

  test("PROJ-9 AC-6: a rule saved elsewhere, such as Always allow on an approval card, refreshes the Rules table", () => {
    const keys = keysForEvent("approval_rules.changed").map((key) => JSON.stringify(key));
    expect(keys).toContain(JSON.stringify(["external-approvals"]));
    expect(keys).toContain(JSON.stringify(["workspace-approval-classes"]));
  });

  test("an entry handled in another window refreshes the attention list", () => {
    expect(keysForEvent("attention.changed")).toContainEqual(["attention"]);
  });

  test("a run change refreshes the active runs of the top bar", () => {
    const keys = keysForEvent("execution.started").map((key) => JSON.stringify(key));
    expect(keys).toContain(JSON.stringify(["runs"]));
  });
});
