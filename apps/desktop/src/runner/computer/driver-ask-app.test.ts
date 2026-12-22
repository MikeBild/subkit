import { describe, expect, test } from "bun:test";
import {
  APPS,
  command,
  error,
  harness,
  NOW,
  NUMBERS,
  ON,
  ok,
  snap,
  WINDOW,
  windows,
} from "./driver.fixture.ts";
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

const HIDDEN_WINDOW = {
  id: "w-9",
  app_name: "Numbers",
  pid: 10,
  title: "",
  bounds: WINDOW,
  is_focused: false,
  accessible: false,
};

function withHiddenWindow() {
  const listed = windows().data as Record<string, unknown>[];
  return ok("list-windows", [...listed, HIDDEN_WINDOW]);
}

describe("bug #1640: a window the app does not show to Accessibility", () => {
  test("a chat listing never offers it, for an app not allowed yet or an allowed one", async () => {
    for (const base of [SAFARI_ONLY, ON]) {
      const h = harness(
        { "list-windows": withHiddenWindow() },
        { askToAllowApp: async () => true },
        base,
      );
      const result = await h.run(command("computer.apps", {}));
      if (result.status !== "done") throw new Error(JSON.stringify(result));
      const listed = (result.output as { windows: Record<string, unknown>[] }).windows;
      expect(listed.map((window) => window.window_id)).not.toContain("w-9");
      expect(listed.map((window) => window.window_id)).toContain("w-1");
    }
  });

  test("a read of it once the app is allowed says the window cannot be read, without the helper's refusal", async () => {
    const { h } = askingHarness(ON, true);
    h.fake.script({
      "list-windows": withHiddenWindow(),
      "list-apps": APPS,
      snapshot: error("snapshot", "ACTION_NOT_SUPPORTED"),
    });
    const result = await h.run(command("computer.snapshot", { window_id: "w-9" }));
    expect(result).toMatchObject({ status: "failed", code: "window_not_readable" });
    expect((result as { detail: string }).detail).toContain("Nothing was sent.");
    expect(h.fake.commands()).not.toContain("snapshot");
  });

  test("it never brings up the ask, since Allow could not make it readable", async () => {
    const { h, asked } = askingHarness(SAFARI_ONLY, true);
    h.fake.script({ "list-windows": withHiddenWindow(), "list-apps": APPS, snapshot: snap() });
    const result = await h.run(command("computer.snapshot", { window_id: "w-9" }));
    expect(result).toMatchObject({ status: "refused", code: "outside_allowance" });
    expect(asked).toEqual([]);
  });

  test("after Allow every window the listing offered for the app is read", async () => {
    const { h, asked } = askingHarness(SAFARI_ONLY, true);
    h.fake.script({
      "list-windows": withHiddenWindow(),
      "list-apps": APPS,
      snapshot: [snap(), error("snapshot", "ACTION_NOT_SUPPORTED")],
    });
    const listing = await h.run(command("computer.apps", {}));
    if (listing.status !== "done") throw new Error(JSON.stringify(listing));
    const offered = (listing.output as { windows: Record<string, unknown>[] }).windows.filter(
      (window) => window.bundle_id === NUMBERS,
    );
    expect(offered.length).toBeGreaterThan(0);
    for (const window of offered) {
      const read = await h.run(command("computer.snapshot", { window_id: window.window_id }));
      expect(read.status).toBe("done");
    }
    expect(asked).toHaveLength(1);
  });
});
