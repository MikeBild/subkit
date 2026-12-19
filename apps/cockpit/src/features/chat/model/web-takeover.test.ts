import { expect, test } from "bun:test";
import type { TakeoverFrame, TakeoverInput } from "@shared/device/takeover.ts";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  packTakeoverFrame,
  type TakeoverSeal,
} from "@shared/device/takeover-seal.ts";
import {
  mergeInputs,
  openWebTakeover,
  type TakeoverPhase,
  type TakeoverStreamFrame,
} from "./web-takeover";

const image: TakeoverFrame = {
  seq: 1,
  width: 1280,
  height: 600,
  url: "https://shop.example/login",
  jpeg: new Uint8Array([1, 2]),
};
const reload: TakeoverInput = { type: "reload" };

function setup(
  options: { joined?: boolean; fail?: boolean; early?: number; silent?: number } = {},
) {
  let early = options.early ?? 0;
  let silent = options.silent ?? 0;
  const phases: TakeoverPhase[] = [];
  const frames: TakeoverFrame[] = [];
  const sent: Uint8Array[] = [];
  const messages: TakeoverStreamFrame[] = [];
  let wake = () => {};
  let closed = false;
  let device: TakeoverSeal | null = null;
  const push = (event: string, data: unknown = {}) => {
    messages.push({ event, data: JSON.stringify(data) });
    wake();
  };
  const takeover = openWebTakeover(
    {
      join: async (publicKey) => {
        if (options.joined === false) return null;
        if (early > 0) {
          early -= 1;
          return "not_yet";
        }
        if (silent > 0) {
          silent -= 1;
          return { command_id: "c1", viewer_id: "v1" };
        }
        const keys = await createTakeoverKeys();
        device = await createTakeoverSeal({
          side: "device",
          keys,
          peer_public_key: publicKey,
          command_id: "c1",
          viewer_id: "v1",
        });
        push("device_key", { public_key: keys.public_key });
        return { command_id: "c1", viewer_id: "v1" };
      },
      async *watch(_viewer, signal) {
        signal.addEventListener("abort", () => wake());
        while (!signal.aborted) {
          const next = messages.shift();
          if (next) yield next;
          else if (closed) return;
          else
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
        }
      },
      send: async (_viewer, sealed) => {
        sent.push(sealed);
        if (options.fail) throw new Error("offline");
      },
    },
    { phase: (phase) => void phases.push(phase), frame: (next) => void frames.push(next) },
    { pause: async () => {}, answerMs: options.silent ? 5 : 10_000 },
  );
  const show = async () => {
    const sealed = await device?.seal(packTakeoverFrame(image));
    push("frame", { sealed: btoa(String.fromCharCode(...(sealed ?? []))) });
  };
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 20_000 && !done(); i += 1) await new Promise((next) => setImmediate(next));
    expect(done()).toBe(true);
  };
  const read = async (index: number) => {
    const opened = await device?.open(sent[index] ?? new Uint8Array());
    return opened ? JSON.parse(new TextDecoder().decode(opened)) : null;
  };
  const drop = () => {
    closed = true;
    wake();
  };
  return { takeover, phases, frames, sent, push, show, until, read, drop, ready: () => device };
}

test("the page appears, and only then input leaves the Cockpit, sealed", async () => {
  const at = setup();
  await at.until(() => at.ready() !== null);
  at.takeover.input(reload);
  await at.show();
  await at.until(() => at.phases.at(-1) === "live");
  expect(at.frames[0]).toEqual(image);
  expect(at.sent).toHaveLength(0);
  at.takeover.input({ type: "text", text: "p\u00e4€s" });
  await at.until(() => at.sent.length === 1);
  expect(new TextDecoder().decode(at.sent[0])).not.toContain("p\u00e4€s");
  expect(await at.read(0)).toEqual([{ type: "text", text: "p\u00e4€s" }]);
  at.takeover.close();
});

test("a lost connection is named and nothing is sent again", async () => {
  const at = setup({ fail: true });
  await at.until(() => at.ready() !== null);
  await at.show();
  await at.until(() => at.phases.at(-1) === "live");
  at.takeover.input(reload);
  at.takeover.input(reload);
  await at.until(() => at.phases.at(-1) === "lost");
  at.takeover.input(reload);
  await at.takeover.done;
  expect(at.sent).toHaveLength(1);
});

test("the end, a second window and a closed stream each get their own state", async () => {
  for (const [event, phase] of [
    ["ended", "ended"],
    ["replaced", "replaced"],
    [null, "lost"],
  ] as const) {
    const at = setup();
    await at.until(() => at.ready() !== null);
    if (event) at.push(event);
    else at.drop();
    await at.takeover.done;
    expect(at.phases.at(-1)).toBe(phase);
  }
});

test("without a device that can do it, the person is sent to the device", async () => {
  const at = setup({ joined: false });
  await at.takeover.done;
  expect(at.phases).toEqual(["connecting", "elsewhere"]);
});

test("only the newest of several pointer moves is sent", () => {
  const move = (x: number): TakeoverInput => ({
    type: "pointer",
    action: "move",
    x,
    y: 0,
    button: "left",
    clicks: 1,
  });
  expect(mergeInputs([move(0.1), move(0.2), reload, move(0.3)])).toEqual([
    move(0.2),
    reload,
    move(0.3),
  ]);
});

test.each([
  ["the computer has not picked the handover up yet", { early: 3 }],
  ["the computer missed the first request", { silent: 1 }],
])("the page still appears when %s", async (_name, options) => {
  const at = setup(options);
  await at.until(() => at.ready() !== null);
  await at.show();
  await at.until(() => at.phases.at(-1) === "live");
  expect(at.phases).toEqual(["connecting", "live"]);
  at.takeover.close();
});

test("a handover that never starts ends with a way on", async () => {
  const never = setup({ early: Number.POSITIVE_INFINITY });
  await never.takeover.done;
  expect(never.phases.at(-1)).toBe("elsewhere");
  const mute = setup({ silent: 99 });
  await mute.takeover.done;
  expect(mute.phases.at(-1)).toBe("elsewhere");
});
