import { describe, expect, test } from "bun:test";
import { historyPaused, historyStorageKey, sentEntries } from "./composer-history";

const ME = "p-me";
const at = (minute: number) => `2026-12-05T09:${String(minute).padStart(2, "0")}:00.000Z`;
const message = (role: string, parts: unknown[], minute: number, origin?: string) => ({
  role,
  parts,
  created_at: at(minute),
  ...(origin ? { origin: origin as "task_run_continuation" } : {}),
});

describe("composer history from the transcript", () => {
  test("keeps my own typed messages, newest first", () => {
    const entries = sentEntries(
      [
        message("user", [{ type: "text", text: "first" }], 1),
        message("assistant", [{ type: "text", text: "answer" }], 2),
        message("user", ["second", { type: "text", text: "line" }], 3),
      ],
      ME,
      ME,
    );
    expect(entries.map((entry) => entry.text)).toEqual(["second\nline", "first"]);
    expect(entries[0]?.at).toBe(Date.parse(at(3)));
  });

  test("skips decisions, run continuations and attachment-only messages", () => {
    const entries = sentEntries(
      [
        message("user", [{ type: "text", decision: { state: "approved" }, text: "✓" }], 1),
        message("user", [{ type: "text", text: "continued" }], 2, "task_run_continuation"),
        message("user", [{ type: "file", url: "x" }], 3),
      ],
      ME,
      ME,
    );
    expect(entries).toEqual([]);
  });

  test("a conversation owned by someone else gives no history", () => {
    const own = [message("user", [{ type: "text", text: "theirs" }], 1)];
    expect(sentEntries(own, "p-other", ME)).toEqual([]);
    expect(sentEntries(own, null, ME)).toEqual([]);
  });

  test("the storage key is per workspace and per person", () => {
    expect(historyStorageKey("t1", "p1")).not.toBe(historyStorageKey("t2", "p1"));
    expect(historyStorageKey("t1", "p1")).not.toBe(historyStorageKey("t1", "p2"));
  });
});

test("a pending form that asks for a secret pauses the history", () => {
  expect(historyPaused(null)).toBe(false);
  expect(historyPaused({ fields: [{ name: "host", label: "Host", type: "text" }] })).toBe(false);
  expect(historyPaused({ fields: [{ name: "token", label: "Token", type: "password" }] })).toBe(
    true,
  );
  expect(
    historyPaused({ fields: [{ name: "key", label: "Key", type: "text", sensitive: true }] }),
  ).toBe(true);
});
