import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createInvalidationBatcher, type InvalidationBatcher } from "./invalidation-batcher";

let client: QueryClient;
let batcher: InvalidationBatcher;
let stops: (() => void)[];

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  batcher = createInvalidationBatcher(client);
  stops = [];
});

afterEach(() => {
  for (const stop of stops) stop();
  batcher.dispose();
  client.clear();
  jest.useRealTimers();
});

test("bug #1353: deferred dispatch work cannot shorten the next refresh interval", async () => {
  let elapsed = 0;
  let calls = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const starts: number[] = [];
  const observer = new QueryObserver(client, {
    queryKey: ["attention"],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      calls += 1;
      if (calls === 3) {
        elapsed += 5;
        jest.advanceTimersByTime(5);
      }
      starts.push(elapsed);
      if (calls === 2) await held;
      return calls;
    },
  });
  stops.push(observer.subscribe(() => undefined));
  await settle();
  const advanceTo = async (target: number) => {
    while (elapsed < target) {
      elapsed += 1;
      jest.advanceTimersByTime(1);
      await settle();
    }
  };
  for (let at = 0; at <= 8000; at += 100) {
    await advanceTo(at);
    batcher.schedule([["attention"]]);
    if (at === 4200) {
      release();
      await settle();
    }
  }
  expect(starts.slice(0, 4)).toEqual([0, 2000, 4205, 6205]);
  await advanceTo(8450);
  expect(starts.at(-1)).toBe(8300);
  const count = starts.length;
  await advanceTo(11000);
  expect(starts).toHaveLength(count);
});
