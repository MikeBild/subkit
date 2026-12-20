import { expect, test } from "bun:test";
import { PauseFlow, type PauseHost } from "./pause-flow.ts";

test("older setup endpoints retain local quiet hours independently of server pause support", async () => {
  const quietHours = { enabled: true, start: "11:00", end: "14:00" };
  const flow = new PauseFlow({
    settings: () => ({ quietHours, pauseUntil: null }),
    setLocalPause: () => {},
    api: () => ({
      send: async (_method, path) =>
        path.endsWith("/setup")
          ? { status: 404, json: {}, traceId: null }
          : { status: 200, json: { paused: false }, traceId: null },
    }),
    render: () => {},
    onError: (_, error) => {
      throw error;
    },
  });
  await Promise.all([flow.load(), flow.loadHours()]);
  expect(flow.quietHours()).toEqual(quietHours);
  expect(flow.changeHours(quietHours)).toBe(false);
  flow.reset();
});

test("Desktop edits the person's server schedule and ignores outstanding results after a profile switch", async () => {
  const updates: unknown[] = [];
  const errors: unknown[] = [];
  const oldSchedule = {
    notifications: { mode: "working_hours", from: "08:30", to: "17:00", days: [2, 4] },
  };
  const response = (json: unknown) => ({ status: 200, json, traceId: null });
  const rendered = Promise.withResolvers<void>();
  const slow = Promise.withResolvers<ReturnType<typeof response>>();
  const started = Promise.withResolvers<void>();
  let delayReads = false;
  const host: PauseHost = {
    api: () => ({
      send: async (method, path, body) => {
        expect(path).toBe("/v1/identity/me/setup");
        if (method === "PUT" && typeof body === "string") {
          const saved = JSON.parse(body);
          updates.push(saved);
          return response(saved);
        }
        if (delayReads) {
          started.resolve();
          return slow.promise;
        }
        return response(oldSchedule);
      },
    }),
    onError: (_, error) => errors.push(error),
    settings: () => ({
      quietHours: { enabled: true, start: "12:00", end: "13:00" },
      pauseUntil: null,
    }),
    setLocalPause: () => {},
    render: () => {
      if (updates.length) rendered.resolve();
    },
  };
  const flow = new PauseFlow(host);
  await flow.loadHours();
  expect(flow.quietHours()).toEqual({ enabled: true, start: "17:00", end: "08:30" });
  expect(flow.changeHours({ enabled: true, start: "18:00", end: "09:00" })).toBe(true);
  await rendered.promise;
  expect(updates).toEqual([
    { notifications: { mode: "working_hours", from: "09:00", to: "18:00", days: [2, 4] } },
  ]);
  delayReads = true;
  const pending = flow.loadHours();
  await started.promise;
  flow.reset();
  slow.resolve(response(oldSchedule));
  await pending;
  expect(flow.quietHours().enabled).toBe(false);
  expect(errors).toEqual([]);
});

test("a pause is told apart from quiet hours", () => {
  const flow = new PauseFlow({
    settings: () => ({
      quietHours: { enabled: false, start: "22:00", end: "07:00" },
      pauseUntil: null,
    }),
    setLocalPause: () => {},
    api: () => null,
    render: () => {},
    onError: () => {},
  });
  expect(flow.paused()).toBe(false);
  flow.onStreamEvent("ping", '{"delivery":"held","held_by":"schedule"}');
  expect(flow.paused()).toBe(false);
  flow.onStreamEvent("ping", '{"delivery":"held","held_by":"pause"}');
  expect(flow.paused()).toBe(true);
  flow.reset();
});
