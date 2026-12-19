import { expect, test } from "bun:test";
import type { TakeoverFrame, TakeoverInput } from "@shared/device/takeover.ts";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  unpackTakeoverFrame,
} from "@shared/device/takeover-seal.ts";
import { createRemoteViewer } from "./remote-viewer.ts";

const frame = (seq: number): TakeoverFrame => ({
  seq,
  width: 1280,
  height: 600,
  url: "https://shop.example/login",
  jpeg: new Uint8Array([seq]),
});

const settle = async (done: () => boolean) => {
  for (let i = 0; i < 20_000 && !done(); i += 1) await new Promise((next) => setImmediate(next));
  expect(done()).toBe(true);
};

async function setup(answer = true, outcomes: (boolean | Error)[] = []) {
  const sent: Uint8Array[] = [];
  const inputs: TakeoverInput[] = [];
  const accepted: string[] = [];
  const device = createRemoteViewer({
    command_id: "c1",
    accept: async (_viewer, key) => {
      accepted.push(key);
      return answer;
    },
    send: async (_viewer, sealed) => {
      const outcome = outcomes.shift() ?? true;
      if (outcome instanceof Error) throw outcome;
      sent.push(sealed);
      return outcome;
    },
    input: (input) => void inputs.push(input),
    pause: async () => {},
    failed: (error) => {
      throw error;
    },
  });
  const open = async (viewer_id: string) => {
    const keys = await createTakeoverKeys();
    await device.join(viewer_id, keys.public_key);
    return createTakeoverSeal({
      side: "viewer",
      keys,
      peer_public_key: accepted.at(-1) ?? "",
      command_id: "c1",
      viewer_id,
    });
  };
  const message = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  return { device, sent, inputs, open, message };
}

test("a person who joins late sees the page at once and can type", async () => {
  const { device, sent, inputs, open, message } = await setup();
  device.frame(frame(1));
  expect(sent).toHaveLength(0);
  const person = await open("v1");
  await settle(() => sent.length === 1);
  const opened = await person.open(sent[0] ?? new Uint8Array());
  expect(opened && unpackTakeoverFrame(opened)).toEqual(frame(1));
  await device.input("v1", await person.seal(message([{ type: "text", text: "p\u00e4€s" }])));
  expect(inputs).toEqual([{ type: "text", text: "p\u00e4€s" }]);
});

test("input before the first image, twice or in a broken form does nothing", async () => {
  const { device, sent, inputs, open, message } = await setup();
  const person = await open("v1");
  await device.input("v1", await person.seal(message([{ type: "reload" }])));
  expect(inputs).toEqual([]);
  device.frame(frame(1));
  await settle(() => sent.length === 1);
  const once = await person.seal(message([{ type: "back" }]));
  await Promise.all([device.input("v1", once), device.input("v1", once)]);
  await device.input("v1", await person.seal(message([{ type: "open", url: "https://x" }])));
  await device.input("v1", new Uint8Array(40));
  expect(inputs).toEqual([{ type: "back" }]);
});

test("after a second window joined, the first one can do nothing", async () => {
  const { device, sent, inputs, open, message } = await setup();
  device.frame(frame(1));
  const first = await open("v1");
  await settle(() => sent.length === 1);
  await open("v2");
  await settle(() => sent.length === 2);
  await device.input("v1", await first.seal(message([{ type: "back" }])));
  expect(inputs).toEqual([]);
});

test("after the end nothing is sent or typed", async () => {
  const { device, sent, inputs, open, message } = await setup();
  device.frame(frame(1));
  const person = await open("v1");
  await settle(() => sent.length === 1);
  device.end();
  device.frame(frame(2));
  await device.input("v1", await person.seal(message([{ type: "back" }])));
  expect(sent).toHaveLength(1);
  expect(inputs).toEqual([]);
});

test("a join the engine does not accept sends no image", async () => {
  const { device, sent, open } = await setup(false);
  await open("v1");
  device.frame(frame(1));
  expect(sent).toHaveLength(0);
});

test("an image that failed to arrive is sent again before input counts", async () => {
  const { device, sent, inputs, open, message } = await setup(true, [new Error("offline")]);
  device.frame(frame(1));
  const seal = await open("v1");
  await settle(() => sent.length === 1);
  expect(unpackTakeoverFrame((await seal.open(sent[0] as Uint8Array)) as Uint8Array)?.seq).toBe(1);
  await settle(() => sent.length === 1);
  await device.input("v1", await seal.seal(message([{ type: "text", text: "a" }])));
  expect(inputs).toHaveLength(1);
});
