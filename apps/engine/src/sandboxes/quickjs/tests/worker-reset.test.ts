import { describe, expect, spyOn, test } from "bun:test";
import { logger } from "../../../logging/index.ts";
import { prewarmSandboxWorkers, runJs, runSandboxWorkerJob } from "../runtime.ts";
import { SandboxRuntimeError, SandboxSyntaxError, SandboxTimeoutError } from "../types.ts";
import { workerFailureResetReason } from "../worker-protocol.ts";

async function hookPid(): Promise<number | undefined> {
  const result = await runJs<number>({
    code: "return 1;",
    input: null,
    clock: null,
    priority: "hook",
  });
  expect(result.output).toBe(1);
  return result.stats.worker_pid;
}

describe("sandbox worker reset semantics", () => {
  test("only infrastructure failure causes reset the worker", () => {
    expect(workerFailureResetReason({ cause_kind: "runtime" })).toBeNull();
    expect(workerFailureResetReason({ cause_kind: "syntax" })).toBeNull();
    expect(workerFailureResetReason({ cause_kind: "interrupt" })).toBeNull();
    expect(workerFailureResetReason(undefined)).toBeNull();
    expect(workerFailureResetReason({ cause_kind: "memory" })).toBe("memory");
    expect(workerFailureResetReason({ cause_kind: "timeout" })).toBe("timeout");
    expect(workerFailureResetReason({ cause_kind: "marshal" })).toBe("marshal");
    expect(workerFailureResetReason({ cause_kind: "stdlib_init" })).toBe("stdlib_init");
  });

  test("user code errors keep the worker alive", async () => {
    const before = await hookPid();
    expect(before).toBeDefined();
    await expect(
      runJs({
        code: "throw new Error('user failure');",
        input: null,
        clock: null,
        priority: "hook",
      }),
    ).rejects.toBeInstanceOf(SandboxRuntimeError);
    await expect(
      runJs({ code: "return (;", input: null, clock: null, priority: "hook" }),
    ).rejects.toBeInstanceOf(SandboxSyntaxError);
    await expect(
      runSandboxWorkerJob({
        op: "evaluate_jsonata",
        source: "$missing(",
        data: {},
        bindings: {},
        clock: null,
        wall_ms: 1_000,
        priority: "hook",
      }),
    ).rejects.toBeInstanceOf(SandboxRuntimeError);
    expect(await hookPid()).toBe(before);
  });

  test("a host deadline resets the worker and the cold start stays outside the next budget", async () => {
    const before = await hookPid();
    await expect(
      runSandboxWorkerJob({
        op: "evaluate_jsonata",
        source: "$sum([1..9999999].($ * 2))",
        data: {},
        bindings: {},
        clock: null,
        wall_ms: 50,
        priority: "hook",
      }),
    ).rejects.toBeInstanceOf(SandboxTimeoutError);
    const timers = spyOn(globalThis, "setTimeout");
    const info = spyOn(logger, "info");
    try {
      const after = await hookPid();
      expect(after).toBeDefined();
      expect(after).not.toBe(before);
      const readyIndex = info.mock.calls.findIndex(
        ([event]) => event.action === "worker.spawned" && event.pid === after,
      );
      expect(readyIndex).toBeGreaterThanOrEqual(0);
      const readyOrder = info.mock.invocationCallOrder[readyIndex]!;
      const coldTimers = timers.mock.calls.map((call, index) => ({
        delay: call[1],
        order: timers.mock.invocationCallOrder[index]!,
      }));
      timers.mockClear();
      expect(await hookPid()).toBe(after);
      expect(timers.mock.calls).toHaveLength(1);
      const jobDeadline = timers.mock.calls[0]![1];
      const deadlines = coldTimers.filter((timer) => timer.delay === jobDeadline);
      expect(deadlines).toHaveLength(1);
      expect(deadlines[0]!.order).toBeGreaterThan(readyOrder);
    } finally {
      info.mockRestore();
      timers.mockRestore();
    }
  });

  test("prewarm stays off unless configured", async () => {
    expect(await prewarmSandboxWorkers()).toBe(false);
  });
});
