import { expect, test } from "bun:test";
import { pollExecutionEvent } from "../adapters/execution-events.ts";

test("poll starts from now, replays a stable event and advances past it", () => {
  const run = { id: "run", status: "running" as const, finished_at: null };
  const initial = pollExecutionEvent(run, "scope", null);
  const finished = { ...run, status: "succeeded" as const, finished_at: new Date(0) };
  expect(initial.events).toEqual([]);
  expect(pollExecutionEvent(finished, "scope", null).events).toEqual([]);
  const next = pollExecutionEvent(finished, "scope", initial.cursor);
  expect(next.events[0]?.eventId).toBe("execution.finished/run");
  expect(pollExecutionEvent(finished, "scope", initial.cursor)).toEqual(next);
  expect(pollExecutionEvent(finished, "scope", next.cursor).events).toEqual([]);
  expect(pollExecutionEvent(finished, "scope", initial.cursor, 1000).truncated).toBe(true);
  expect(() => pollExecutionEvent(finished, "other", initial.cursor)).toThrow();
});
