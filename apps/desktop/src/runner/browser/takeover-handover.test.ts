import { expect, test } from "bun:test";
import type { DeviceCommand, DeviceResult } from "@shared/device/protocol.ts";
import type { DeviceAdapter } from "../adapter.ts";
import { command } from "./actions.fixture.ts";
import { withTakeover } from "./takeover-handover.ts";

function setup(answer: DeviceResult, start: () => Promise<boolean> = async () => true) {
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
    handedBack: async (partition) => void log.push(`handed back ${partition}`),
    pause: async () => void log.push("pause"),
    takeover: () => ({
      start,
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
test("after the hand-back SubKit learns that, and nothing about the page", async () => {
  const { log, run } = setup(back);
  expect(await run("browser.handover", { reason: "sign_in", partition: "p1" })).toEqual(back);
  expect(log).toEqual([
    "pause",
    "opened",
    expect.stringContaining("person browser.handover"),
    "handed back p1",
    "closed",
    "end",
  ]);
});

test("a stopped takeover closes the stream and hands nothing back", async () => {
  const { log, run } = setup({ status: "stopped" });
  expect(await run("browser.handover", { reason: "sign_in" })).toEqual({ status: "stopped" });
  expect(log).toContain("end");
  expect(log.some((line) => line.startsWith("handed back"))).toBe(false);
});

test.each([
  ["reports no image", async () => false],
  ["breaks", async () => Promise.reject(new Error("no proxy"))],
])("when the live page %s the person is told and can still hand back", async (_name, start) => {
  const { log, run } = setup(back, start);
  expect((await run("browser.handover", { reason: "sign_in" })).status).toBe("done");
  expect(log).toContain("unavailable");
});

test("an app handover keeps its own way", async () => {
  const { log, run } = setup(back);
  await run("computer.handover", { reason: "sign_in" });
  expect(log).toHaveLength(1);
});
