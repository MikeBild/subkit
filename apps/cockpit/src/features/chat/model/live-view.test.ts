import { expect, test } from "bun:test";
import {
  type DeviceCall,
  desktopLiveBridgeOf,
  groupSteps,
  handoverEndedWithoutYou,
  liveFromCalls,
  parseLive,
  shouldOpenLive,
} from "./live-view";

const RAW = {
  session_id: "conv-1",
  source: "chat",
  capability: "browser",
  status: "running",
  target: "https://www.shop.example/",
  page: { url: "https://www.shop.example/a", title: " Shop " },
  steps: [
    { id: "1", kind: "browser.open", target: "https://www.shop.example/", status: "done" },
    { id: "2", kind: "browser.snapshot", target: "https://www.shop.example/", status: "done" },
    { id: "3", kind: "browser.snapshot", target: "https://www.shop.example/", status: "done" },
    { id: "4", kind: "browser.unknown", target: "", status: "done" },
  ],
  image: { version: 2, at: 5 },
  image_missing: null,
  injection: false,
  stoppable: true,
};

test("the desktop state becomes a session, unknown parts are dropped", () => {
  const live = parseLive(RAW);
  expect(live).toMatchObject({
    sessionId: "conv-1",
    page: { title: "Shop" },
    image: { version: 2, at: 5 },
    app: null,
  });
  expect(live?.steps.map((step) => [step.kind, step.host])).toEqual([
    ["browser.open", "shop.example"],
    ["browser.snapshot", "shop.example"],
    ["browser.snapshot", "shop.example"],
  ]);
  for (const broken of [null, "x", {}, { ...RAW, status: "idle" }, { ...RAW, session_id: "" }])
    expect(parseLive(broken)).toBeNull();
  expect(
    parseLive({ ...RAW, page: { url: "javascript:x" }, image: { version: "2" } }),
  ).toMatchObject({ page: null, image: null });
});

test("repeated steps become one line with a count", () => {
  const groups = groupSteps(parseLive(RAW)?.steps ?? []);
  expect(groups.map((group) => [group.kind, group.count])).toEqual([
    ["browser.open", 1],
    ["browser.snapshot", 2],
  ]);
});

test("the panel opens once for the visible conversation and stays closed when dismissed", () => {
  const live = parseLive(RAW);
  const fresh = { opened: null, dismissed: null };
  expect(shouldOpenLive(live, "conv-1", fresh, true)).toBe(true);
  expect(shouldOpenLive(live, "conv-2", fresh, true)).toBe(false);
  expect(shouldOpenLive(live, "conv-1", fresh, false)).toBe(false);
  expect(shouldOpenLive(live, "conv-1", { ...fresh, opened: "conv-1" }, true)).toBe(false);
  expect(shouldOpenLive(live, "conv-1", { ...fresh, dismissed: "conv-1" }, true)).toBe(false);
  expect(shouldOpenLive(parseLive({ ...RAW, status: "finished" }), "conv-1", fresh, true)).toBe(
    false,
  );
});

test("older desktop apps have no live bridge", async () => {
  const live = {
    state: async () => RAW,
    onState: () => () => {},
    image: async () => ({ version: 1, png: new Uint8Array([1]) }),
    stop: async () => {},
    handBack: async () => {},
    onFrame: () => () => {},
    input: async () => {},
  };
  expect(desktopLiveBridgeOf({ protocolVersion: 7, live })).toBeNull();
  expect(desktopLiveBridgeOf({ protocolVersion: 8 })).toBeNull();
  expect(desktopLiveBridgeOf({ protocolVersion: 8, live: { ...live, stop: 1 } })).toBeNull();
  const bridge = desktopLiveBridgeOf({ protocolVersion: 8, live });
  expect((await bridge?.state())?.sessionId).toBe("conv-1");
  expect((await bridge?.image())?.version).toBe(1);
});

test("without the desktop app the steps come from the conversation", () => {
  const call = (id: string, tool: string, more: Partial<DeviceCall> = {}): DeviceCall => ({
    id,
    tool,
    confirmation_state: null,
    outcome: "ok",
    ...more,
  });
  const calls = [
    call("1", "browser_open", {
      input: { url: "https://shop.example/" },
      output: { ok: true, data: { url: "https://shop.example/a", title: "Shop" } },
    }),
    call("2", "search_knowledge"),
    call("3", "files_list"),
    call("4", "browser_press", { outcome: null }),
  ];
  const live = liveFromCalls("conv-1", calls, [], true);
  expect(live).toMatchObject({
    capability: "browser",
    status: "running",
    page: { title: "Shop" },
    stoppable: true,
    image: null,
  });
  expect(live?.steps.map((step) => [step.id, step.host, step.status])).toEqual([
    ["1", "shop.example", "done"],
    ["4", "shop.example", "running"],
  ]);
  expect(liveFromCalls("c", calls.slice(1, 3), [], true)).toBeNull();
  expect(liveFromCalls("c", calls.slice(0, 1), [], false)?.status).toBe("finished");
  const stopped = call("7", "browser_handover", {
    outcome: "error",
    output: { status: "aborted", error_code: "cancelled", message: "The run was stopped." },
  });
  const ended = liveFromCalls("c", [...calls.slice(0, 1), stopped], [], false);
  expect(ended?.status).toBe("stopped");
  expect(ended?.steps.map((step) => step.status)).toEqual(["done", "stopped"]);
  expect(liveFromCalls("c", [stopped, ...calls.slice(0, 1)], [], false)?.status).toBe("finished");
  expect(liveFromCalls("c", [stopped], [], true)?.status).toBe("running");
  const asking = [
    call("5", "browser_press", { outcome: "pending", confirmation_state: "pending" }),
  ];
  expect(liveFromCalls("c", asking, [], false)?.status).toBe("asking");
  const handover = [{ callId: "6", toolName: "browser_handover", done: false }];
  expect(liveFromCalls("c", [], handover, true)?.status).toBe("handover");
  expect(liveFromCalls("c", [], handover, false)?.status).toBe("handover");
  expect(
    liveFromCalls("c", calls, [{ callId: "4", toolName: "browser_press", done: false }], true)
      ?.steps,
  ).toHaveLength(2);
});

test("a handover that ran into a time limit did not happen, a declined one is done", () => {
  const status = (outcome: string) =>
    liveFromCalls(
      "c",
      [{ id: "1", tool: "browser_handover", output: {}, confirmation_state: null, outcome }],
      [],
      false,
    )?.steps[0]?.status;
  expect(status("expired")).toBe("failed");
  expect(status("ok")).toBe("done");
});

test("bug #1668: a handover that failed is said to have ended without the person", () => {
  const live = parseLive(RAW);
  if (!live) throw new Error("no live session");
  const handover = (status: "waiting" | "failed" | "done") => ({
    id: "h",
    kind: "browser.handover" as const,
    host: "shop.example",
    status,
  });
  const read = {
    id: "r",
    kind: "browser.snapshot" as const,
    host: "shop.example",
    status: "done" as const,
  };
  expect(handoverEndedWithoutYou({ ...live, steps: [handover("failed"), read] })).toBe(true);
  expect(
    handoverEndedWithoutYou({ ...live, status: "finished", steps: [handover("failed")] }),
  ).toBe(true);
  expect(handoverEndedWithoutYou({ ...live, steps: [handover("done"), read] })).toBe(false);
  expect(
    handoverEndedWithoutYou({ ...live, status: "handover", steps: [handover("waiting")] }),
  ).toBe(false);
  expect(
    handoverEndedWithoutYou({
      ...live,
      steps: [handover("failed"), { ...handover("done"), id: "h2" }],
    }),
  ).toBe(false);
  expect(handoverEndedWithoutYou(live)).toBe(false);
});

test("a handover keeps the reason the person needs to read", () => {
  const reason = "Sign in to members.example.com so I can download your invoice.";
  const step = { id: "h", kind: "browser.handover", status: "waiting", target: reason };
  const live = parseLive({ ...(RAW as object), status: "handover", steps: [step] });
  expect(live?.steps[0]).toMatchObject({ host: null, reason });
  expect(live?.steps.at(-1)?.reason).toBe(reason);
});
