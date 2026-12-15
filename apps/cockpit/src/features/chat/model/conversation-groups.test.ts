import { describe, expect, test } from "bun:test";
import {
  clusterBySubject,
  conversationGroupOf,
  groupConversations,
  parsePinned,
  togglePinned,
} from "./conversation-groups";

const NOW = new Date(2026, 11, 5, 15, 0, 0);
const at = (days: number, hour = 10) => new Date(2026, 11, 5 - days, hour, 0, 0).toISOString();

const row = (id: string, days: number, outcome?: string) => ({
  id,
  updated_at: at(days),
  last_activity_at: at(days),
  outcome,
});

describe("conversation groups", () => {
  test("pinned first, then waiting, then by day", () => {
    const pinned = new Set(["p"]);
    expect(conversationGroupOf(row("p", 30), pinned, NOW)).toBe("pinned");
    expect(conversationGroupOf(row("w", 30, "awaiting_you"), pinned, NOW)).toBe("waiting");
    expect(conversationGroupOf(row("t", 0), pinned, NOW)).toBe("today");
    expect(conversationGroupOf(row("y", 1), pinned, NOW)).toBe("yesterday");
    expect(conversationGroupOf(row("k", 5), pinned, NOW)).toBe("week");
    expect(conversationGroupOf(row("o", 9), pinned, NOW)).toBe("older");
  });

  test("groups keep their order, drop empty ones and sort by last activity", () => {
    const groups = groupConversations(
      [row("o", 9), row("t1", 0), row("y", 1), { ...row("t2", 0), last_activity_at: at(0, 14) }],
      new Set(),
      NOW,
    );
    expect(groups.map((group) => group.id)).toEqual(["today", "yesterday", "older"]);
    expect(groups[0]?.items.map((item) => item.id)).toEqual(["t2", "t1"]);
  });

  test("conversations about the same task or workflow sit together under the latest one", () => {
    const ordered = [
      { ...row("a", 0), target_workflow_id: "wf-1" },
      row("b", 0),
      { ...row("c", 0), task_id: "task-1", target_workflow_id: "wf-1" },
      { ...row("d", 0), target_workflow_id: "wf-1" },
      { ...row("e", 0), task_id: "task-1" },
    ];
    expect(clusterBySubject(ordered).map((item) => item.id)).toEqual(["a", "d", "b", "c", "e"]);
    const groups = groupConversations(
      [
        { ...row("t1", 0), last_activity_at: at(0, 14), target_workflow_id: "wf-1" },
        { ...row("t2", 0), last_activity_at: at(0, 13) },
        { ...row("t3", 0), last_activity_at: at(0, 12), target_workflow_id: "wf-1" },
        { ...row("y1", 1), target_workflow_id: "wf-1" },
      ],
      new Set(),
      NOW,
    );
    expect(groups.map((group) => group.items.map((item) => item.id))).toEqual([
      ["t1", "t3", "t2"],
      ["y1"],
    ]);
  });

  test("a pin toggles on and off and survives broken storage", () => {
    expect(togglePinned([], "a")).toEqual(["a"]);
    expect(togglePinned(["a", "b"], "a")).toEqual(["b"]);
    expect(parsePinned('["a",1,"b"]')).toEqual(["a", "b"]);
    expect(parsePinned("{")).toEqual([]);
    expect(parsePinned(null)).toEqual([]);
  });
});
