import { describe, expect, test } from "bun:test";
import { command, harness, NUMBERS, ON } from "./driver.fixture.ts";
import { APP_ASKED_DETAIL } from "./results.ts";

const SAFARI_ONLY = { ...ON, apps: ON.apps.filter((app) => app.bundle_id !== NUMBERS) };

function askingHarness(base = SAFARI_ONLY) {
  const asked: { bundle_id: string; name: string | null }[] = [];
  const h = harness({}, { askToAllowApp: (app) => asked.push(app) }, base);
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

  test("a chat step asks the person to allow it and is refused with a retry hint", async () => {
    const { h, asked } = askingHarness();
    const result = await h.run(command("computer.snapshot", { window_id: "w-1" }));
    expect(result).toEqual({
      status: "refused",
      code: "outside_allowance",
      detail: APP_ASKED_DETAIL,
    });
    expect(asked.map((app) => app.bundle_id)).toEqual([NUMBERS]);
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
