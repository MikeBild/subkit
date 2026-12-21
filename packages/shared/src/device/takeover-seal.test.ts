import { expect, test } from "bun:test";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  isTakeoverPublicKey,
  packTakeoverFrame,
  unpackTakeoverFrame,
} from "./takeover-seal.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array | null) => (value ? new TextDecoder().decode(value) : null);

async function pair(commands: [string, string] = ["c1", "c1"]) {
  const [device, viewer] = await Promise.all([createTakeoverKeys(), createTakeoverKeys()]);
  const shared = { viewer_id: "v1" };
  return {
    device: await createTakeoverSeal({
      ...shared,
      side: "device",
      keys: device,
      peer_public_key: viewer.public_key,
      command_id: commands[0],
    }),
    viewer: await createTakeoverSeal({
      ...shared,
      side: "viewer",
      keys: viewer,
      peer_public_key: device.public_key,
      command_id: commands[1],
    }),
  };
}

test("both sides read each other and nobody reads the message on the way", async () => {
  const { device, viewer } = await pair();
  const sealed = await viewer.seal(bytes("p\u00e4€s"));
  expect(new TextDecoder().decode(sealed)).not.toContain("p\u00e4€s");
  expect(text(await device.open(sealed))).toBe("p\u00e4€s");
  expect(text(await viewer.open(await device.seal(bytes("image"))))).toBe("image");
});

test("a repeated, reordered or changed message is dropped", async () => {
  const { device, viewer } = await pair();
  const first = await viewer.seal(bytes("1"));
  const second = await viewer.seal(bytes("2"));
  const changed = second.slice();
  changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
  expect(await device.open(changed)).toBeNull();
  expect(text(await device.open(second))).toBe("2");
  expect(await device.open(first)).toBeNull();
  expect(await device.open(second)).toBeNull();
});

test("the same message arriving twice at once counts once", async () => {
  const { device, viewer } = await pair();
  const sealed = await viewer.seal(bytes("1"));
  const opened = await Promise.all([device.open(sealed), device.open(sealed)]);
  expect(opened.filter((item) => item !== null)).toHaveLength(1);
});

test("a message from another takeover, or sent back to its sender, is dropped", async () => {
  const other = await pair(["c1", "c2"]);
  expect(await other.device.open(await other.viewer.seal(bytes("1")))).toBeNull();
  const { viewer } = await pair();
  expect(await viewer.open(await viewer.seal(bytes("1")))).toBeNull();
});

test("only a full public key is accepted", async () => {
  const keys = await createTakeoverKeys();
  expect(isTakeoverPublicKey(keys.public_key)).toBe(true);
  expect(isTakeoverPublicKey(`${keys.public_key}A`)).toBe(false);
  expect(isTakeoverPublicKey(null)).toBe(false);
});

test("an image travels with its size and address", () => {
  const frame = {
    seq: 3,
    width: 1280,
    height: 577,
    url: "https://shop.example/\u00e4",
    jpeg: new Uint8Array([1, 2, 3]),
  };
  expect(unpackTakeoverFrame(packTakeoverFrame(frame))).toEqual(frame);
  expect(unpackTakeoverFrame(new Uint8Array([0, 0, 0, 99, 1]))).toBeNull();
  expect(unpackTakeoverFrame(new Uint8Array([0, 0, 0, 1, 1]))).toBeNull();
});
