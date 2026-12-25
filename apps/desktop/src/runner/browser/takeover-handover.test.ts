import { expect, test } from "bun:test";
import type { DeviceCommand, DeviceResult } from "@shared/device/protocol.ts";
import { HANDOVER_UNAVAILABLE } from "../../shared/local/handover.ts";
import type { DeviceAdapter } from "../adapter.ts";
import { createHandover } from "../handover.ts";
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
    allowSitesOf: (current) => void log.push(`sites of ${current.command_id}`),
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
    endUnavailable: () => void log.push("ended"),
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
    "sites of cmd-1",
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

function waitingPerson(start: () => Promise<boolean>) {
  const log: string[] = [];
  const handover = createHandover("1", () => {});
  const wrapped = withTakeover({
    handover: handover.adapter,
    handedBack: async () => void log.push("handed back"),
    pause: async () => {},
    allowSitesOf: () => {},
    takeover: (_partition, events) => ({
      start: () => start().finally(() => (lose = events.lost)),
      input: () => "sent",
      focusedField: async () => null,
      end: async () => void log.push("end"),
    }),
    opened: () => {},
    closed: () => void log.push("closed"),
    frame: () => {},
    unavailable: () => void log.push("unavailable"),
    endUnavailable: (id) => handover.unavailable(id),
  });
  let lose = () => {};
  const run = (signal = new AbortController().signal) =>
    wrapped.execute(command("browser.handover" as never, { reason: "sign_in" }), signal);
  return { log, run, handover, lost: () => lose() };
}

test.each([
  ["reports no image", async () => false],
  ["breaks", async () => Promise.reject(new Error("no proxy"))],
])(
  "bug #1668: when the live page %s the handover ends as unavailable, never as handed back",
  async (_name, start) => {
    const { log, run } = waitingPerson(start);
    const result = await run();
    expect(result).toEqual(HANDOVER_UNAVAILABLE);
    expect(log.filter((entry) => entry === "unavailable")).toHaveLength(1);
    expect(log).toContain("end");
  },
);

test("bug #1668: a takeover that is lost while the person works ends as unavailable", async () => {
  const { run, lost } = waitingPerson(async () => true);
  const waiting = run();
  await Bun.sleep(0);
  lost();
  expect(await waiting).toEqual(HANDOVER_UNAVAILABLE);
});

test("bug #1668: with a working takeover the handover waits for the person's hand-back", async () => {
  const { run, handover } = waitingPerson(async () => true);
  const waiting = run();
  await Bun.sleep(0);
  handover.handBack("cmd-1");
  expect((await waiting).status).toBe("done");
});

test("bug #1668: stopping a handover that could not start still ends as stopped", async () => {
  const { run } = waitingPerson(async () => false);
  const stop = new AbortController();
  stop.abort();
  expect(await run(stop.signal)).toEqual({ status: "stopped" });
});

test("an app handover keeps its own way", async () => {
  const { log, run } = setup(back);
  await run("computer.handover", { reason: "sign_in" });
  expect(log).toHaveLength(1);
});
