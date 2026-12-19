import { expect, test } from "bun:test";
import { COCKPIT_LIVE_STEPS, cockpitLive, liveChatHref } from "./cockpit-live.ts";
import { AT, BROWSER_SCRIPT } from "./local/live-view.fixture.ts";
import { INITIAL_LIVE, reduceLive, reduceLiveAll } from "./local/live-view-model.ts";

test("the Cockpit sees nothing before a session starts", () => {
  expect(cockpitLive(INITIAL_LIVE, AT)).toBeNull();
});

test("the Cockpit gets the session, its steps and when the image was taken", () => {
  const live = reduceLiveAll(INITIAL_LIVE, [
    ...BROWSER_SCRIPT,
    { type: "page", url: "https://portal.example-bank.de/a", title: "Portal" },
  ]);
  expect(cockpitLive(live, null)).toEqual({
    session_id: "s-browser",
    source: "schedule",
    capability: "browser",
    status: "handover",
    target: "https://portal.example-bank.de",
    app_ask: null,
    page: { url: "https://portal.example-bank.de/a", title: "Portal" },
    steps: [
      {
        id: "b1",
        kind: "browser.handover",
        target: "https://portal.example-bank.de",
        status: "waiting",
      },
    ],
    image: null,
    image_missing: null,
    injection: false,
    error: null,
    stoppable: true,
  });
  expect(cockpitLive(reduceLive(live, { type: "screenshot" }), AT)?.image).toEqual({
    version: 1,
    at: AT,
  });
});

test("a long session sends only its latest steps", () => {
  let live = reduceLiveAll(INITIAL_LIVE, BROWSER_SCRIPT.slice(0, 1));
  for (let i = 0; i < 80; i += 1)
    live = reduceLive(live, {
      type: "running",
      command_id: `c${i}`,
      kind: "browser.open",
      target: "x",
    });
  const steps = cockpitLive(live, null)?.steps ?? [];
  expect(steps).toHaveLength(COCKPIT_LIVE_STEPS);
  expect(steps.at(-1)?.id).toBe("c79");
});

test("the live view leads to the chat, and for a task to the chat of its run", () => {
  expect(liveChatHref({ session_id: "c1", source: "chat" })).toBe("/cockpit/chat/c1");
  expect(liveChatHref({ session_id: "r1", source: "task" })).toBe("/cockpit/task-runs/r1");
  expect(liveChatHref({ session_id: "e1", source: "schedule" })).toBeUndefined();
  expect(liveChatHref({ session_id: null, source: "chat" })).toBeUndefined();
});
