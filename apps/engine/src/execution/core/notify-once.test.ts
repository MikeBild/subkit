import { expect, test } from "bun:test";
import {
  addNotifyOncePending,
  notifyOnceItemKey,
  notifyOnceStoredKey,
  readNotifyOnceLedger,
  recordNotifyOnce,
  selectNotifyOnce,
  takeNotifyOncePending,
} from "./notify-once.ts";

const now = new Date("2026-12-22T09:00:00.000Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

test("an item key comes from the named field, else from id, url or link", () => {
  expect(notifyOnceItemKey({ id: 7, url: "https://x.example/a" }, undefined)).toBe("7");
  expect(notifyOnceItemKey({ link: " https://x.example/a " }, undefined)).toBe(
    "https://x.example/a",
  );
  expect(notifyOnceItemKey({ listing: { ref: "H-1" } }, "listing.ref")).toBe("H-1");
  expect(notifyOnceItemKey("plain-id", undefined)).toBe("plain-id");
  expect(notifyOnceItemKey({ id: "" }, undefined)).toBeNull();
  expect(notifyOnceItemKey({ title: "no key" }, "url")).toBeNull();
});

test("stored keys are hashes of the normalized URL", () => {
  const key = notifyOnceStoredKey("https://Dealer.example/a/?utm_source=mail#top");
  expect(key).toBe(notifyOnceStoredKey("https://dealer.example/a"));
  expect(key).toMatch(/^[0-9a-f]{64}$/);
  expect(notifyOnceStoredKey("id-1")).not.toBe(notifyOnceStoredKey("id-2"));
});

test("selection drops items sent within the TTL, repeats and items without a key", () => {
  const ledger = readNotifyOnceLedger({
    sent: {
      [notifyOnceStoredKey("a")]: daysAgo(10),
      [notifyOnceStoredKey("b")]: daysAgo(200),
    },
  });
  const selection = selectNotifyOnce({
    items: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "c" }, { title: "none" }],
    key: undefined,
    ledger,
    now,
    ttl_days: 180,
  });
  expect(selection.items).toEqual([{ id: "b" }, { id: "c" }]);
  expect(selection.keys).toEqual([notifyOnceStoredKey("b"), notifyOnceStoredKey("c")]);
  expect(selection.already_sent).toBe(1);
  expect(selection.unkeyed).toBe(1);
});

test("an unreadable ledger counts as empty", () => {
  expect(readNotifyOnceLedger(null).sent).toEqual({});
  expect(readNotifyOnceLedger({ sent: { k: "not a date", j: 3 } }).sent).toEqual({});
});

test("recording sets the send time, prunes expired keys and keeps the newest within the cap", () => {
  const ledger = readNotifyOnceLedger({
    sent: { old: daysAgo(181), mid: daysAgo(5), recent: daysAgo(1) },
  });
  const next = recordNotifyOnce({ ledger, keys: ["new"], now, ttl_days: 180, cap: 2 });
  expect(next.sent).toEqual({ new: now.toISOString(), recent: daysAgo(1) });
});

test("pending commits are grouped by the send step and taken once", () => {
  const first = addNotifyOncePending(undefined, "send", {
    step_id: "fresh",
    keys: ["k1"],
    ttl_days: 180,
  });
  const replaced = addNotifyOncePending(first, "send", {
    step_id: "fresh",
    keys: ["k2"],
    ttl_days: 180,
  });
  expect(replaced.send).toEqual([{ step_id: "fresh", keys: ["k2"], ttl_days: 180 }]);
  const taken = takeNotifyOncePending(replaced, "send");
  expect(taken.pending).toHaveLength(1);
  expect(taken.rest).toEqual({});
  expect(takeNotifyOncePending(taken.rest, "send").pending).toEqual([]);
});
