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
    handedBack: async (partition, typed) =>
      void log.push(`handed back ${partition} ${typed.map((entry) => entry.value).join()}`.trim()),
    pause: async () => void log.push("pause"),
    takeover: () => ({
      start,
      input: () => "sent",
      focusedField: async () => null,
      end: async () => void log.push("end"),
    }),
    opened: (_id, takeover) => {
      log.push("opened");
      takeover.input({ type: "text", text: "hunter2" });
    },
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
    "closed",
    "handed back p1 hunter2",
    "end",
  ]);
});

test.each([
  { status: "stopped" },
  { status: "failed", code: "deadline", detail: "late" },
] as DeviceResult[])("a takeover that ends as %o still protects what was typed", async (answer) => {
  const { log, run } = setup(answer);
  expect(await run("browser.handover", { reason: "sign_in" })).toEqual(answer);
  expect(log).toContain("end");
  expect(log).toContain("handed back undefined hunter2");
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
