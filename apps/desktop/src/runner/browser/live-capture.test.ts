import { expect, test } from "bun:test";
import type { DeviceResult } from "@shared/device/protocol.ts";
import { command, live, ok, setup } from "./actions.fixture.ts";
import { createLiveCapture, type LiveImage } from "./live-capture.ts";

const DONE: DeviceResult = { status: "done", output: null, evidence: {} };
const PRESS = command("browser.press", { action: "click", ref: "e1" });

function capture(shoot: () => Promise<LiveImage>) {
  const clock = { now: 10_000 };
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const emitted: LiveImage[] = [];
  const subject = createLiveCapture({
    shoot,
    emit: (_command, image) => emitted.push(image),
    now: () => clock.now,
    later: (run, ms) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => {
        timer.off = true;
      };
    },
  });
  return { subject, clock, timers, emitted };
}

const IMAGE: LiveImage = { ok: true, png: new Uint8Array([1]) };

test("an image follows a finished action, at most once a second", async () => {
  const { subject, clock, timers, emitted } = capture(async () => IMAGE);
  subject.after(PRESS, DONE);
  expect(timers[0]?.ms).toBe(0);
  timers[0]?.run();
  await subject.pause();
  expect(emitted).toEqual([IMAGE]);
  clock.now += 300;
  subject.after(PRESS, DONE);
  expect(timers[1]?.ms).toBe(700);
});

test("the next action cancels a planned image and waits for a running one", async () => {
  let finish: (image: LiveImage) => void = () => {};
  const { subject, timers, emitted } = capture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  subject.after(PRESS, DONE);
  await subject.pause();
  expect(timers[0]?.off).toBe(true);
  subject.after(PRESS, DONE);
  timers[1]?.run();
  let free = false;
  const paused = subject.pause().then(() => {
    free = true;
  });
  await Promise.resolve();
  expect(free).toBe(false);
  finish(IMAGE);
  await paused;
  expect(emitted).toEqual([IMAGE]);
});

test("reading, failed steps and a failing capture show no false image", async () => {
  const { subject, timers, emitted } = capture(() => Promise.reject(new Error("gone")));
  subject.after(command("browser.snapshot", {}), DONE);
  subject.after(PRESS, { status: "failed", code: "x", detail: "x" });
  expect(timers).toHaveLength(0);
  subject.after(PRESS, DONE);
  timers[0]?.run();
  await subject.pause();
  expect(emitted).toEqual([{ ok: false, reason: "unavailable" }]);
});

test("after the person hands the page back, the next read shows the page as it is now", async () => {
  const { subject, timers, emitted } = capture(async () => IMAGE);
  const read = command("browser.snapshot", {});
  subject.handedBack();
  subject.after(read, { status: "failed", code: "x", detail: "x" });
  expect(timers).toHaveLength(0);
  subject.after(read, DONE);
  timers[0]?.run();
  await subject.pause();
  expect(emitted).toEqual([IMAGE]);
  subject.after(read, DONE);
  expect(timers).toHaveLength(1);
});

test("the adapter never hands out an image it could not redact", async () => {
  const { adapter } = setup(
    { url: "https://shop.example.com/", title: "" },
    {
      extra: { agent_browser_eval: () => ok({ result: "junk" }) },
    },
  );
  expect(await adapter.capture("main", live())).toEqual({ ok: false, reason: "unavailable" });
});
