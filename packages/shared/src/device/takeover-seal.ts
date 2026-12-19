import { type TakeoverFrame, TakeoverFrameSchema } from "./takeover.ts";

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const COUNTER_BYTES = 8;
const IV_BYTES = 12;
const KEY_PATTERN = /^[A-Za-z0-9_-]{87}$/u;

export type TakeoverSide = "device" | "viewer";

export interface TakeoverKeys {
  readonly public_key: string;
  readonly private_key: CryptoKey;
}

export interface TakeoverSeal {
  seal(bytes: Uint8Array): Promise<Uint8Array>;
  open(message: Uint8Array): Promise<Uint8Array | null>;
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export function isTakeoverPublicKey(value: unknown): value is string {
  return typeof value === "string" && KEY_PATTERN.test(value);
}

export function takeoverSealAvailable(): boolean {
  return globalThis.crypto?.subtle !== undefined;
}

export async function createTakeoverKeys(): Promise<TakeoverKeys> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { public_key: toBase64Url(raw), private_key: pair.privateKey };
}

export async function createTakeoverSeal(input: {
  side: TakeoverSide;
  keys: TakeoverKeys;
  peer_public_key: string;
  command_id: string;
  viewer_id: string;
}): Promise<TakeoverSeal> {
  if (!isTakeoverPublicKey(input.peer_public_key)) throw new Error("invalid takeover key");
  const peer = await crypto.subtle.importKey(
    "raw",
    fromBase64Url(input.peer_public_key),
    CURVE,
    false,
    [],
  );
  const secret = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, input.keys.private_key, 256),
    "HKDF",
    false,
    ["deriveKey"],
  );
  const text = new TextEncoder();
  const own = input.keys.public_key;
  const [device, viewer] =
    input.side === "device" ? [own, input.peer_public_key] : [input.peer_public_key, own];
  const salt = await crypto.subtle.digest("SHA-256", text.encode(`${device}.${viewer}`));
  const bound = (from: TakeoverSide) =>
    text.encode(JSON.stringify(["subkit-takeover-v1", input.command_id, input.viewer_id, from]));
  const keyFrom = (from: TakeoverSide) =>
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: bound(from) },
      secret,
      { name: "AES-GCM", length: 256 },
      false,
      [from === input.side ? "encrypt" : "decrypt"],
    );
  const other: TakeoverSide = input.side === "device" ? "viewer" : "device";
  const [sending, receiving] = await Promise.all([keyFrom(input.side), keyFrom(other)]);
  let sent = 0;
  let received = 0;

  const parameters = (from: TakeoverSide, counter: Uint8Array) => {
    const iv = new Uint8Array(IV_BYTES);
    iv.set(counter, IV_BYTES - COUNTER_BYTES);
    return { name: "AES-GCM", iv, additionalData: bound(from) };
  };

  return {
    async seal(bytes) {
      sent += 1;
      const counter = new Uint8Array(COUNTER_BYTES);
      new DataView(counter.buffer).setBigUint64(0, BigInt(sent));
      const body = new Uint8Array(
        await crypto.subtle.encrypt(parameters(input.side, counter), sending, bytes.slice()),
      );
      const message = new Uint8Array(COUNTER_BYTES + body.length);
      message.set(counter);
      message.set(body, COUNTER_BYTES);
      return message;
    },
    async open(message) {
      if (message.length <= COUNTER_BYTES) return null;
      const counter = message.slice(0, COUNTER_BYTES);
      const number = Number(new DataView(counter.buffer).getBigUint64(0));
      if (!Number.isSafeInteger(number) || number <= received) return null;
      try {
        const plain = await crypto.subtle.decrypt(
          parameters(other, counter),
          receiving,
          message.slice(COUNTER_BYTES),
        );
        if (number <= received) return null;
        received = number;
        return new Uint8Array(plain);
      } catch {
        return null;
      }
    },
  };
}

export function packTakeoverFrame(frame: TakeoverFrame): Uint8Array {
  const { jpeg, ...head } = frame;
  const header = new TextEncoder().encode(JSON.stringify(head));
  const bytes = new Uint8Array(4 + header.length + jpeg.length);
  new DataView(bytes.buffer).setUint32(0, header.length);
  bytes.set(header, 4);
  bytes.set(jpeg, 4 + header.length);
  return bytes;
}

export function unpackTakeoverFrame(bytes: Uint8Array): TakeoverFrame | null {
  if (bytes.length < 5) return null;
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  if (length > bytes.length - 4) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));
    const parsed = TakeoverFrameSchema.safeParse({ ...head, jpeg: bytes.slice(4 + length) });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
