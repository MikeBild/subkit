import { expect, test } from "bun:test";
import type { DeviceCommand, DeviceResult } from "@shared/device/protocol.ts";
import type { DeviceAdapter } from "../adapter.ts";
import { command } from "./actions.fixture.ts";
import { withTakeover } from "./takeover-handover.ts";

function setup(answer: DeviceResult, page: DeviceResult, starts = true) {
  const log: string[] = [];
  const adapter = (name: string, run: (command: DeviceCommand) => DeviceResult): DeviceAdapter => ({
    name,
    version: "1",
    kinds: ["browser.handover", "computer.handover"],
    execute: async (current) => {
      log.push(`${name} ${current.kind} ${JSON.stringify(current.args)}`);
      return run(current);
    },
  });
  const wrapped = withTakeover({
    handover: adapter("person", () => answer),
    browser: adapter("subkit", () => page),
    pause: async () => void log.push("pause"),
    takeover: () => ({
      start: async () => starts,
      input: () => "sent",
      end: async () => void log.push("end"),
    }),
    opened: () => void log.push("opened"),
    closed: () => void log.push("closed"),
    frame: () => {},
    unavailable: () => void log.push("unavailable"),
  });
  const run = (kind: DeviceCommand["kind"], args: unknown) =>
    wrapped.execute(command(kind as never, args), new AbortController().signal);
  return { log, run };
}

const back: DeviceResult = { status: "done", output: { handed_back: true }, evidence: {} };
const page: DeviceResult = {
  status: "done",
  output: { url: "https://shop.example/account", title: "Account", snapshot: { snapshot: "x" } },
  evidence: {},
};

test("after the hand-back SubKit reads the page again and continues from there", async () => {
  const { log, run } = setup(back, page);
  expect(await run("browser.handover", { reason: "sign_in", partition: "p1" })).toMatchObject({
    status: "done",
    output: { handed_back: true, title: "Account" },
  });
  expect(log.slice(0, 3)).toEqual([
    "pause",
    "opened",
    expect.stringContaining("person browser.handover"),
  ]);
  expect(log.slice(3, 5)).toEqual(["closed", "end"]);
  expect(log[5]).toContain("subkit browser.snapshot");
  expect(log[5]).not.toContain("reason");
});

test("a stopped takeover closes the stream and reads nothing", async () => {
  const { log, run } = setup({ status: "stopped" }, page);
  expect(await run("browser.handover", { reason: "sign_in" })).toEqual({ status: "stopped" });
  expect(log).toContain("end");
  expect(log.some((line) => line.startsWith("subkit"))).toBe(false);
});

test("a page that cannot be read still counts as handed back", async () => {
  const { run } = setup(back, { status: "failed", code: "x", detail: "y" });
  expect(await run("browser.handover", { reason: "sign_in" })).toEqual(back);
});

test("without an image the person is told and can still hand back", async () => {
  const { log, run } = setup(back, page, false);
  expect((await run("browser.handover", { reason: "sign_in" })).status).toBe("done");
  expect(log).toContain("unavailable");
});

test("an app handover keeps its own way", async () => {
  const { log, run } = setup(back, page);
  await run("computer.handover", { reason: "sign_in" });
  expect(log).toHaveLength(1);
});
