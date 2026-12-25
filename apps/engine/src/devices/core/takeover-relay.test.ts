import { expect, test } from "bun:test";
import {
  createTakeoverRelay,
  type DeviceTakeoverEvent,
  type ViewerEvent,
} from "./takeover-relay.ts";

const target = { command_id: "c1", device_id: "d1" };
const viewer = { viewer_id: "v1", user_id: "u1", public_key: "pk1" };
const bytes = (value: number) => new Uint8Array([value]);

function setup() {
  const relay = createTakeoverRelay();
  const device: DeviceTakeoverEvent[] = [];
  const off = relay.connectDevice("d1", (event) => void device.push(event));
  return { relay, device, off };
}

async function collect(stream: AsyncGenerator<ViewerEvent>): Promise<ViewerEvent[]> {
  const events: ViewerEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

test("the key comes first, a slow viewer gets only the newest image, then the end", async () => {
  const { relay } = setup();
  expect(relay.join(target, viewer)).toBe(true);
  relay.accept(target, "v1", "dk");
  relay.frame(target, "v1", bytes(1));
  relay.frame(target, "v1", bytes(2));
  const stream = relay.watch("c1", "v1", "u1", new AbortController().signal);
  expect((await stream.next()).value).toEqual({ type: "device_key", public_key: "dk" });
  expect((await stream.next()).value).toEqual({ type: "frame", sealed: bytes(2) });
  const rest = collect(stream);
  relay.end("c1");
  expect(await rest).toEqual([{ type: "ended" }]);
  expect(relay.size()).toBe(0);
});

test("a second window takes over and the first one learns it", async () => {
  const { relay, device } = setup();
  relay.join(target, viewer);
  const first = collect(relay.watch("c1", "v1", "u1", new AbortController().signal));
  relay.join(target, { ...viewer, viewer_id: "v2" });
  expect(await first).toEqual([{ type: "replaced" }]);
  expect(relay.size()).toBe(1);
  expect(relay.input("c1", "v1", "u1", bytes(1))).toBe(false);
  expect(relay.input("c1", "v2", "u1", bytes(1))).toBe(true);
  expect(device.at(-1)).toMatchObject({ event: "takeover.input", viewer_id: "v2" });
});

test("another person or another device gets nothing", async () => {
  const { relay } = setup();
  relay.join(target, viewer);
  expect(relay.input("c1", "v1", "u2", bytes(1))).toBe(false);
  expect(await collect(relay.watch("c1", "v1", "u2", new AbortController().signal))).toEqual([]);
  const foreign = { command_id: "c1", device_id: "d2" };
  expect(relay.accept(foreign, "v1", "dk")).toBe(false);
  expect(relay.frame(foreign, "v1", bytes(1))).toBe(false);
  expect(relay.size()).toBe(1);
});

test("a device that reconnects learns the waiting viewer again", () => {
  const { relay, off } = setup();
  off();
  expect(relay.join(target, viewer)).toBe(false);
  expect(relay.input("c1", "v1", "u1", bytes(1))).toBe(false);
  const again: DeviceTakeoverEvent[] = [];
  relay.connectDevice("d1", (event) => void again.push(event));
  expect(again).toEqual([
    { event: "takeover.viewer", command_id: "c1", viewer_id: "v1", public_key: "pk1" },
  ]);
});

test("nothing stays behind when the viewer leaves", async () => {
  const { relay } = setup();
  relay.join(target, viewer);
  const leave = new AbortController();
  const watching = collect(relay.watch("c1", "v1", "u1", leave.signal));
  leave.abort();
  expect(await watching).toEqual([]);
  expect(relay.size()).toBe(0);
  expect(relay.frame(target, "v1", bytes(1))).toBe(false);
});

test("handing back reaches only a device that is connected", () => {
  const { relay, device, off } = setup();
  expect(relay.handBack(target)).toBe(true);
  expect(device).toEqual([{ event: "takeover.hand_back", command_id: "c1" }]);
  off();
  expect(relay.handBack(target)).toBe(false);
  expect(device).toHaveLength(1);
});

test("a page counts as watched only while someone has it open", () => {
  const { relay } = setup();
  expect(relay.watched("c1")).toBe(false);
  relay.join(target, viewer);
  expect(relay.watched("c1")).toBe(true);
  relay.end("c1");
  expect(relay.watched("c1")).toBe(false);
});
