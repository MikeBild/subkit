import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { QueryClient, type QueryKey, QueryObserver } from "@tanstack/react-query";
import {
  createInvalidationBatcher,
  INVALIDATION_MAX_WAIT_MS,
  INVALIDATION_QUIET_MS,
  type InvalidationBatcher,
} from "./invalidation-batcher";
import { keysForEvent } from "./live-invalidation";

interface Watched {
  fetches: string[];
  release: () => void;
}

let client: QueryClient;
let batcher: InvalidationBatcher;
let stops: (() => void)[];
let gate: Promise<void> | null;
let open: (() => void) | null;

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
}

function watch(key: QueryKey, log: string[]): Watched {
  const observer = new QueryObserver(client, {
    queryKey: key,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      log.push(JSON.stringify(key));
      if (gate) await gate;
      return log.length;
    },
  });
  stops.push(observer.subscribe(() => undefined));
  return { fetches: log, release: () => open?.() };
}

function hold(): void {
  gate = new Promise((resolve) => {
    open = () => {
      gate = null;
      open = null;
      resolve();
    };
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  batcher = createInvalidationBatcher(client);
  stops = [];
  gate = null;
  open = null;
});

afterEach(() => {
  for (const stop of stops) stop();
  batcher.dispose();
  client.clear();
  jest.useRealTimers();
});

describe("coalescing live invalidations", () => {
  type Action = [number, "mount" | "remove" | "schedule" | "now" | "release", string];
  const interleavings: {
    name: string;
    actions: Action[];
    held?: [string, number];
    expected: Record<string, number[]>;
  }[] = [
    {
      name: "G-2 cancels while absent",
      actions: [
        [0, "mount", "attention"],
        [0, "schedule", "attention"],
        [100, "remove", "attention"],
        [200, "now", "attention"],
        [300, "mount", "attention"],
      ],
      expected: { attention: [0, 300] },
    },
    {
      name: "exact cancellation preserves same-prefix sibling and excludes remount",
      actions: [
        [0, "mount", "runs/active"],
        [0, "mount", "runs/choices"],
        [0, "schedule", "runs"],
        [100, "remove", "runs/active"],
        [200, "now", "runs/active"],
        [300, "mount", "runs/active"],
      ],
      expected: { "runs/active": [0, 300], "runs/choices": [0, 450] },
    },
    {
      name: "broad cancellation cancels absent child and future discovery",
      actions: [
        [0, "mount", "runs/active"],
        [0, "schedule", "runs/active"],
        [100, "remove", "runs/active"],
        [200, "now", "runs"],
        [300, "mount", "runs/active"],
      ],
      expected: { "runs/active": [0, 300] },
    },
    {
      name: "G-1 retains the later isolated quiet window",
      actions: [
        [0, "mount", "attention"],
        [0, "schedule", "attention"],
        [100, "remove", "attention"],
        [100, "mount", "attention"],
        [200, "now", "attention"],
        [1900, "schedule", "attention"],
      ],
      expected: { attention: [0, 100, 200, 2350] },
    },
    {
      name: "held late mount receives fresh trailing value",
      actions: [
        [0, "schedule", "attention"],
        [100, "mount", "attention"],
        [600, "release", "attention"],
      ],
      held: ["attention", 1],
      expected: { attention: [100, 600] },
    },
    {
      name: "new event after cancellation restores late-mount coverage",
      actions: [
        [0, "mount", "runs/active"],
        [0, "schedule", "runs"],
        [100, "remove", "runs/active"],
        [200, "now", "runs/active"],
        [250, "schedule", "runs"],
        [300, "mount", "runs/active"],
        [800, "release", "runs/active"],
      ],
      held: ["runs/active", 2],
      expected: { "runs/active": [0, 300, 800] },
    },
    {
      name: "slow deferred refresh retains sibling cap and trailing refresh",
      actions: (
        [
          [0, "mount", "runs/active"],
          [0, "mount", "runs/choices"],
          ...Array.from({ length: 80 }, (_, i): Action => [i * 100, "schedule", "runs"]),
          [5500, "release", "runs/active"],
        ] as Action[]
      ).sort((a, b) => a[0] - b[0]),
      held: ["runs/active", 2],
      expected: {
        "runs/active": [0, 2000, 5500, 7500, 8350],
        "runs/choices": [0, 2000, 4000, 6000, 8000],
      },
    },
  ];

  test.each(interleavings)(
    "bug #1353 interleavings: $name",
    async ({ actions, held, expected }) => {
      let elapsed = 0;
      const starts: Record<string, number[]> = {};
      const unmounts = new Map<string, () => void>();
      const values = new Map<string, () => number | undefined>();
      let release = () => {};
      const response = new Promise<void>((resolve) => {
        release = resolve;
      });
      const advanceTo = async (target: number) => {
        while (elapsed < target) {
          elapsed += 1;
          jest.advanceTimersByTime(1);
          await settle();
        }
      };
      for (const [at, action, name] of actions) {
        await advanceTo(at);
        const key = name.split("/");
        switch (action) {
          case "mount": {
            const log = starts[name] ?? [];
            starts[name] = log;
            const observer = new QueryObserver(client, {
              queryKey: key,
              staleTime: Number.POSITIVE_INFINITY,
              queryFn: async () => {
                log.push(elapsed);
                const snapshot = log.length;
                if (held?.[0] === name && held[1] === snapshot) await response;
                return snapshot;
              },
            });
            const stop = observer.subscribe(() => undefined);
            stops.push(stop);
            unmounts.set(name, stop);
            values.set(name, () => observer.getCurrentResult().data);
            break;
          }
          case "remove":
            unmounts.get(name)?.();
            client.removeQueries({ queryKey: key, exact: true });
            break;
          case "schedule":
            batcher.schedule([key]);
            break;
          case "now":
            await batcher.now([key]);
            break;
          case "release":
            release();
            break;
        }
        await settle();
      }
      await advanceTo(12_000);
      expect(starts).toEqual(expected);
      for (const [name, timeline] of Object.entries(expected))
        expect(values.get(name)?.()).toBe(timeline.length);
    },
  );

  test("bug #1353: replacing a query cannot leave a timer that consumes a later burst", async () => {
    const starts: number[] = [];
    let elapsed = 0;
    const mount = () => {
      const observer = new QueryObserver(client, {
        queryKey: ["attention"],
        staleTime: Number.POSITIVE_INFINITY,
        queryFn: async () => {
          starts.push(elapsed);
          return elapsed;
        },
      });
      const stop = observer.subscribe(() => undefined);
      stops.push(stop);
      return stop;
    };
    const advance = async (ms: number) => {
      for (let tick = 0; tick < ms; tick += 1) {
        elapsed += 1;
        jest.advanceTimersByTime(1);
        await settle();
      }
    };
    const stop = mount();
    await settle();
    batcher.schedule([["attention"]]);
    await advance(100);
    stop();
    client.removeQueries({ queryKey: ["attention"], exact: true });
    mount();
    await settle();
    await advance(100);
    await batcher.now([["attention"]]);
    await advance(1_700);
    batcher.schedule([["attention"]]);
    await advance(449);
    expect(starts).toEqual([0, 100, 200]);
    await advance(1);
    expect(starts).toEqual([0, 100, 200, 2_350]);
    await advance(4_000);
    expect(starts).toEqual([0, 100, 200, 2_350]);
  });

  test("bug #1353: a query mounted during the quiet window receives the deferred fresh value", async () => {
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(100);
    let release: () => void = () => {};
    const initial = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const observer = new QueryObserver(client, {
      queryKey: ["attention"],
      staleTime: Number.POSITIVE_INFINITY,
      queryFn: async () => {
        calls += 1;
        if (calls === 1) {
          await initial;
          return "old";
        }
        return "fresh";
      },
    });
    stops.push(observer.subscribe(() => undefined));
    jest.advanceTimersByTime(350);
    await settle();
    release();
    await settle();
    expect(observer.getCurrentResult().data).toBe("fresh");
    expect(calls).toBe(2);
  });

  test("bug #1353: immediate sibling refresh preserves the empty prefix quiet deadline", async () => {
    watch(["runs"], []);
    await settle();
    batcher.schedule([["attention"], ["runs"]]);
    await batcher.now([["runs"]]);
    jest.advanceTimersByTime(100);
    const log: string[] = [];
    watch(["attention"], log);
    await settle();
    jest.advanceTimersByTime(350);
    await settle();
    expect(log).toHaveLength(2);
  });

  test("a burst of 20 events fetches the attention list exactly once", async () => {
    const log: string[] = [];
    watch(["attention"], log);
    await settle();
    log.length = 0;

    for (let event = 0; event < 20; event += 1) {
      batcher.schedule(
        keysForEvent(event % 2 ? "execution.completed" : "connector.health_changed"),
      );
      jest.advanceTimersByTime(50);
      await settle();
    }
    expect(log).toEqual([]);

    jest.advanceTimersByTime(INVALIDATION_QUIET_MS);
    await settle();
    expect(log).toEqual(['["attention"]']);
  });

  test("a steady stream still refreshes, at most once per maximum wait", async () => {
    const log: string[] = [];
    watch(["attention"], log);
    await settle();
    log.length = 0;

    const ticks = INVALIDATION_MAX_WAIT_MS / 100;
    for (let tick = 0; tick < ticks; tick += 1) {
      batcher.schedule([["attention"]]);
      jest.advanceTimersByTime(100);
      await settle();
    }
    expect(log).toEqual(['["attention"]']);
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
    expect(starts.at(-1)).toBe(8450);
    const count = starts.length;
    await advanceTo(11000);
    expect(starts).toHaveLength(count);
  });

  test("bug #1353: a slow response keeps continuous refresh starts two seconds apart", async () => {
    const starts: number[] = [];
    let version = 0;
    let elapsed = 0;
    let releaseSlowResponse: () => void = () => {};
    const slowResponse = new Promise<void>((resolve) => {
      releaseSlowResponse = resolve;
    });
    const seen: number[] = [];
    const observer = new QueryObserver(client, {
      queryKey: ["attention"],
      staleTime: Number.POSITIVE_INFINITY,
      queryFn: async () => {
        starts.push(elapsed);
        const snapshot = version;
        if (starts.length === 2) {
          await slowResponse;
        }
        return snapshot;
      },
    });
    stops.push(
      observer.subscribe((result) => {
        if (result.data !== undefined) seen.push(result.data);
      }),
    );
    await settle();
    const initial = starts[0]!;

    for (let tick = 0; tick < 50; tick += 1) {
      version += 1;
      batcher.schedule(keysForEvent("connector.updated"));
      elapsed += 200;
      jest.advanceTimersByTime(200);
      await settle();
      if (elapsed === 4_200) {
        releaseSlowResponse();
        await settle();
      }
    }
    const during = starts.slice(1);
    expect(during.length).toBeGreaterThanOrEqual(3);
    expect(during[0]! - initial).toBe(2_000);
    for (let index = 1; index < during.length; index += 1) {
      expect(during[index]! - during[index - 1]!).toBeGreaterThanOrEqual(2_000);
    }

    elapsed += 450;
    jest.advanceTimersByTime(450);
    await settle();
    expect(client.getQueryData(["attention"])).toBe(50);
    expect(seen.every((value, index) => index === 0 || value >= seen[index - 1]!)).toBe(true);
    const count = starts.length;
    elapsed += 4_000;
    jest.advanceTimersByTime(4_000);
    await settle();
    expect(starts).toHaveLength(count);
  });

  test("bug #1353: settling attention preserves the independent runs deadline", async () => {
    const attentionLog: string[] = [];
    const runsLog: string[] = [];
    const attention = watch(["attention"], attentionLog);
    watch(["runs"], runsLog);
    await settle();
    attentionLog.length = 0;
    runsLog.length = 0;

    hold();
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(450);
    await settle();
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(450);
    await settle();

    for (let tick = 0; tick < 20; tick += 1) {
      batcher.schedule([["runs"]]);
      jest.advanceTimersByTime(100);
      await settle();
      if (tick === 16) {
        attention.release();
        await settle();
      }
      if (tick < 19) expect(runsLog).toEqual([]);
    }
    expect(runsLog).toEqual(['["runs"]']);
    expect(attentionLog).toHaveLength(2);
  });

  test("bug #1353: a slow runs query preserves its same-prefix sibling deadline", async () => {
    let elapsed = 0;
    let releaseSlowResponse: () => void = () => {};
    const slowResponse = new Promise<void>((resolve) => {
      releaseSlowResponse = resolve;
    });
    const activeStarts: number[] = [];
    const siblingStarts: number[] = [];
    for (const [name, starts] of [
      ["active", activeStarts],
      ["workflow-filter-choices", siblingStarts],
    ] as const) {
      const observer = new QueryObserver(client, {
        queryKey: ["runs", name],
        staleTime: Number.POSITIVE_INFINITY,
        queryFn: async () => {
          starts.push(elapsed);
          if (name === "active" && starts.length === 2) await slowResponse;
          return elapsed;
        },
      });
      stops.push(observer.subscribe(() => undefined));
    }
    await settle();
    for (let tick = 0; tick < 80; tick += 1) {
      batcher.schedule(keysForEvent("execution.updated"));
      elapsed += 100;
      jest.advanceTimersByTime(100);
      await settle();
      if (elapsed === 5_500) {
        releaseSlowResponse();
        await settle();
      }
    }
    expect(siblingStarts).toEqual([0, 2_000, 4_000, 6_000, 8_000]);
    expect(activeStarts).toEqual([0, 2_000, 5_500, 7_500]);
  });

  test("keys are refreshed in the order they first arrived, each once", async () => {
    const log: string[] = [];
    watch(["runs"], log);
    watch(["attention"], log);
    watch(["decisions"], log);
    await settle();
    log.length = 0;

    batcher.schedule([["decisions"], ["attention"]]);
    batcher.schedule([["runs"], ["decisions"]]);
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(INVALIDATION_QUIET_MS);
    await settle();
    expect(log).toEqual(['["decisions"]', '["attention"]', '["runs"]']);
  });

  test("an event during a running fetch starts no second fetch, then exactly one follow-up", async () => {
    const log: string[] = [];
    const attention = watch(["attention"], log);
    await settle();
    log.length = 0;

    hold();
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(INVALIDATION_QUIET_MS);
    await settle();
    expect(log).toEqual(['["attention"]']);

    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(INVALIDATION_QUIET_MS);
    await settle();
    batcher.schedule([["attention"]]);
    jest.advanceTimersByTime(INVALIDATION_QUIET_MS);
    await settle();
    expect(log).toEqual(['["attention"]']);

    attention.release();
    await settle();
    expect(log).toEqual(['["attention"]', '["attention"]']);

    jest.advanceTimersByTime(INVALIDATION_MAX_WAIT_MS);
    await settle();
    expect(log).toHaveLength(2);
  });

  test("an immediate refresh drops the pending one for the same key", async () => {
    const log: string[] = [];
    watch(["attention"], log);
    await settle();
    log.length = 0;

    batcher.schedule([["attention"]]);
    await batcher.now([["attention"]]);
    expect(log).toEqual(['["attention"]']);

    jest.advanceTimersByTime(INVALIDATION_MAX_WAIT_MS);
    await settle();
    expect(log).toEqual(['["attention"]']);
  });

  test("an immediate prefix refresh clears both sibling deadlines", async () => {
    const log: string[] = [];
    watch(["runs", "active"], log);
    watch(["runs", "workflow-filter-choices"], log);
    await settle();
    log.length = 0;

    batcher.schedule([["runs"], ["runs", "active"]]);
    await batcher.now([["runs"]]);
    expect(log).toEqual(['["runs","active"]', '["runs","workflow-filter-choices"]']);
    jest.advanceTimersByTime(4_000);
    await settle();
    expect(log).toHaveLength(2);
  });

  test("an immediate exact-key refresh preserves its pending sibling", async () => {
    const log: string[] = [];
    watch(["runs", "active"], log);
    watch(["runs", "workflow-filter-choices"], log);
    await settle();
    log.length = 0;

    batcher.schedule([["runs"], ["runs", "active"]]);
    await batcher.now([["runs", "active"]]);
    expect(log).toEqual(['["runs","active"]']);
    jest.advanceTimersByTime(450);
    await settle();
    expect(log).toEqual(['["runs","active"]', '["runs","workflow-filter-choices"]']);
    jest.advanceTimersByTime(4_000);
    await settle();
    expect(log).toHaveLength(2);
  });

  test("a truncated stream refreshes everything once and drops what was pending", async () => {
    const log: string[] = [];
    watch(["attention"], log);
    watch(["runs"], log);
    await settle();
    log.length = 0;

    batcher.schedule([["attention"]]);
    batcher.everything();
    await settle();
    expect([...log].sort()).toEqual(['["attention"]', '["runs"]']);

    jest.advanceTimersByTime(INVALIDATION_MAX_WAIT_MS);
    await settle();
    expect(log).toHaveLength(2);
  });
});
