import { describe, expect, test } from "bun:test";
import { TAKEOVER_INPUTS_PER_SECOND, type TakeoverFrame } from "@shared/device/takeover.ts";
import { createTakeover, FIRST_IMAGE_ATTEMPTS, type StreamSocket } from "./takeover.ts";
import { heldButton, streamEvent, streamMessages } from "./takeover-wire.ts";

const size = { width: 1280, height: 600 };
const frame = (seq: number, data = "AAAA") =>
  JSON.stringify({
    type: "frame",
    seq,
    data,
    metadata: { deviceWidth: size.width, deviceHeight: size.height },
  });

function setup(port: number | null = 4000, first_image_ms?: number) {
  const log: string[] = [];
  const frames: TakeoverFrame[] = [];
  let message: (data: unknown) => void = () => {};
  let drop: () => void = () => {};
  const socket: StreamSocket = {
    send: (text) => void log.push(text),
    close: () => void log.push("socket closed"),
    onMessage: (listener) => {
      message = listener;
    },
    onClose: (listener) => {
      drop = listener;
    },
  };
  const takeover = createTakeover({
    stream: {
      open: async () => port,
      close: async () => void log.push("stream closed"),
      navigate: async (tool) => void log.push(tool),
      focusedField: async () => null,
    },
    connect: (url) => {
      log.push(url);
      return socket;
    },
    frame: (next) => void frames.push(next),
    lost: () => void log.push("lost"),
    now: () => 5_000,
    ...(first_image_ms === undefined ? {} : { first_image_ms }),
  });
  return { takeover, log, frames, receive: (data: unknown) => message(data), drop: () => drop() };
}

const click = {
  type: "pointer",
  action: "down",
  x: 0.5,
  y: 0.5,
  button: "left",
  clicks: 1,
} as const;

describe("takeover", () => {
  test("input counts only after the first image", async () => {
    const { takeover, log, frames, receive } = setup();
    expect(await takeover.start()).toBe(true);
    expect(log).toEqual(["ws://127.0.0.1:4000/?pacing=ack&maxFps=8"]);
    expect(takeover.input(click)).toBe("not_ready");
    receive(JSON.stringify({ type: "url", url: "https://shop.example/login" }));
    receive(frame(3));
    expect(frames[0]).toMatchObject({ seq: 3, ...size, url: "https://shop.example/login" });
    expect(log.at(-1)).toBe('{"type":"ack","seq":3}');
    expect(takeover.input(click)).toBe("sent");
    expect(JSON.parse(log.at(-1) ?? "")).toMatchObject({
      eventType: "mousePressed",
      x: 640,
      y: 300,
    });
  });

  test("tool commands and results in the stream never leave the runner", async () => {
    const { takeover, frames, log, receive } = setup();
    await takeover.start();
    const before = log.length;
    for (const type of ["command", "result", "status", "console"])
      receive(JSON.stringify({ type, data: "secret", params: { text: "secret" } }));
    receive("not json");
    expect(frames).toEqual([]);
    expect(log).toHaveLength(before);
  });

  test("the end closes the stream once and refuses later input", async () => {
    const { takeover, log, frames, receive } = setup();
    await takeover.start();
    receive(frame(1));
    await Promise.all([takeover.end(), takeover.end()]);
    expect(log.slice(-2)).toEqual(["socket closed", "stream closed"]);
    receive(frame(2));
    expect(frames).toHaveLength(1);
    expect(takeover.input(click)).toBe("ended");
  });

  test("a lost stream stops input until a new image", async () => {
    const { takeover, log, receive, drop } = setup();
    await takeover.start();
    receive(frame(1));
    drop();
    expect(log.at(-1)).toBe("lost");
    expect(takeover.input(click)).toBe("not_ready");
  });

  test("a stream that never shows an image reconnects and then ends as lost", async () => {
    const { takeover, log, receive } = setup(4000, 5);
    await takeover.start();
    receive(frame(1, "A".repeat(700_000)));
    await Bun.sleep(60);
    expect(log.filter((entry) => entry.startsWith("ws://"))).toHaveLength(FIRST_IMAGE_ATTEMPTS);
    expect(log.filter((entry) => entry === "lost")).toHaveLength(1);
    expect(log.at(-1)).toBe("lost");
  });

  test("one image is enough: a page that stands still is not lost", async () => {
    const { takeover, log, receive } = setup(4000, 5);
    await takeover.start();
    receive(frame(1));
    await Bun.sleep(40);
    expect(log).not.toContain("lost");
    expect(takeover.input(click)).toBe("sent");
  });

  test("without a stream the takeover does not start", async () => {
    const { takeover, log } = setup(null);
    expect(await takeover.start()).toBe(false);
    expect(log).toEqual(["stream closed"]);
  });

  test("a flood of input is cut", async () => {
    const { takeover, receive } = setup();
    await takeover.start();
    receive(frame(1));
    const answers = Array.from({ length: TAKEOVER_INPUTS_PER_SECOND + 1 }, () =>
      takeover.input(click),
    );
    expect(answers.at(-2)).toBe("sent");
    expect(answers.at(-1)).toBe("too_fast");
  });

  test("the kind of the field is asked through the stream's own access", async () => {
    expect(await setup().takeover.focusedField()).toBeNull();
  });

  test("back and reload are the only navigation", async () => {
    const { takeover, log, receive } = setup();
    await takeover.start();
    receive(frame(1));
    takeover.input({ type: "back" });
    takeover.input({ type: "reload" });
    expect(log.slice(-2)).toEqual(["agent_browser_back", "agent_browser_reload"]);
  });
});

describe("stream messages", () => {
  test("text becomes single characters and line breaks become Enter", () => {
    expect(streamMessages({ type: "text", text: "\u00e4€\n" }, size)).toEqual([
      { type: "input_keyboard", eventType: "char", text: "\u00e4" },
      { type: "input_keyboard", eventType: "char", text: "€" },
      expect.objectContaining({ eventType: "keyDown", key: "Enter", text: "\r" }),
    ]);
  });

  test("a drag keeps the button pressed until it is released", () => {
    const size = { width: 100, height: 100 };
    const at = { x: 0.5, y: 0.5 } as const;
    const down = { type: "pointer", action: "down", button: "left", clicks: 1, ...at } as const;
    const move = { type: "pointer", action: "move", button: "left", clicks: 0, ...at } as const;
    const held = heldButton(null, down);
    expect(streamMessages(move, size, held)[0]).toMatchObject({ button: "left", buttons: 1 });
    expect(heldButton(held, move)).toBe("left");
    const released = heldButton(held, { ...down, action: "up" });
    expect(released).toBeNull();
    expect(streamMessages(move, size, released)[0]).not.toHaveProperty("button");
  });

  test("points stay inside the page", () => {
    expect(streamMessages({ ...click, x: 1, y: 1 }, size)[0]).toMatchObject({ x: 1279, y: 599 });
  });

  test("an image that is too large is acknowledged but not shown", () => {
    expect(streamEvent(frame(9, "A".repeat(700_000)))).toEqual({ type: "skipped", seq: 9 });
  });
});
