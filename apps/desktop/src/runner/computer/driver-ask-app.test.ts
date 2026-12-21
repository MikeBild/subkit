import { describe, expect, test } from "bun:test";
import { command, harness, NOW, NUMBERS, ON } from "./driver.fixture.ts";
import { APP_ASKED_DETAIL, APP_DENIED_DETAIL } from "./results.ts";

const SAFARI_ONLY = { ...ON, apps: ON.apps.filter((app) => app.bundle_id !== NUMBERS) };

function askingHarness(base = SAFARI_ONLY, allow = false) {
  const asked: { bundle_id: string; name: string | null }[] = [];
  let allowed = false;
  const h = harness(
    {},
    {
      askToAllowApp: async (app) => {
        asked.push(app);
        allowed = allow;
        return allow;
      },
    },
    () => (allowed ? { ...base, apps: ON.apps } : base),
  );
  return { h, asked };
}

describe("an app that is not allowed yet", () => {
  test("a chat listing shows its window as needing an allowance, without the title", async () => {
    const { h } = askingHarness();
    const result = await h.run(command("computer.apps", {}));
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    const listed = (result.output as { windows: Record<string, unknown>[] }).windows;
    const numbers = listed.find((window) => window.bundle_id === NUMBERS);
    expect(numbers).toEqual({
      window_id: "w-1",
      bundle_id: NUMBERS,
      app: "Numbers",
      focused: true,
      needs_allowance: true,
    });
    expect(listed.some((window) => window.app === "Terminal")).toBe(false);
  });

  test("a workflow listing leaves it out", async () => {
    const { h } = askingHarness();
    const result = await h.run({ ...command("computer.apps", {}), execution_id: "exec-1" });
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    const listed = (result.output as { windows: Record<string, unknown>[] }).windows;
    expect(listed.some((window) => window.bundle_id === NUMBERS)).toBe(false);
  });

  test("a chat step asks the person, and a no ends the step for good", async () => {
    const { h, asked } = askingHarness();
    const result = await h.run(command("computer.snapshot", { window_id: "w-1" }));
    expect(result).toEqual({
      status: "refused",
      code: "outside_allowance",
      detail: APP_DENIED_DETAIL,
    });
    expect(asked.map((app) => app.bundle_id)).toEqual([NUMBERS]);
  });

  test("a yes lets the same step go on, and the live view shows the wait", async () => {
    const { h, asked } = askingHarness(SAFARI_ONLY, true);
    const result = await h.run(command("computer.snapshot", { window_id: "w-1" }));
    expect(result.status).toBe("done");
    expect(asked).toHaveLength(1);
    expect(h.progress.map((item) => item.progress.type)).toEqual([
      "running",
      "app_ask",
      "running",
      "result",
    ]);
  });

  test("without an answer in time the step ends and says to retry later", async () => {
    const h = harness(
      {},
      {
        askToAllowApp: (_app, signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve(false), { once: true });
          }),
      },
      SAFARI_ONLY,
    );
    const result = await h.run({
      ...command("computer.snapshot", { window_id: "w-1" }),
      deadline_at: new Date(NOW + 5_000).toISOString(),
    });
    expect(result).toEqual({
      status: "refused",
      code: "outside_allowance",
      detail: APP_ASKED_DETAIL,
    });
  });

  test("a workflow step never asks and keeps the plain refusal", async () => {
    const { h, asked } = askingHarness();
    const workflow = {
      ...command("computer.snapshot", { window_id: "w-1" }),
      execution_id: "exec-1",
    };
    const result = await h.run(workflow);
    expect(result).toMatchObject({ status: "refused" });
    expect(result).not.toMatchObject({ detail: APP_ASKED_DETAIL });
    expect(asked).toEqual([]);
  });

  test("an app on the keep-out list is never asked about", async () => {
    const { h, asked } = askingHarness({
      ...SAFARI_ONLY,
      keep_out: [{ bundle_id: NUMBERS, display: "Numbers" }],
    });
    const result = await h.run(command("computer.snapshot", { window_id: "w-1" }));
    expect(result).toMatchObject({ status: "refused", code: "outside_allowance" });
    expect(result).not.toMatchObject({ detail: APP_ASKED_DETAIL });
    expect(asked).toEqual([]);
  });

  test("an allowed app runs without an ask", async () => {
    const { h, asked } = askingHarness(ON);
    const result = await h.run(command("computer.snapshot", { window_id: "w-1" }));
    expect(result.status).toBe("done");
    expect(asked).toEqual([]);
  });
});
