import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import { validateSubject } from "./core/subject.ts";

// QA-14480 journeys 1 and 2, black-box: pure verdicts of qa/desktop-chat-blackbox/browser-cases.mjs.
const PUBLIC_ID = "desktop-chat-opens-public-website-with-no-allowed-sites";
const PRIVATE_ID = "desktop-private-address-refused-without-ask";

type Body = { messages?: unknown[]; tools?: unknown[] };
type Answer = {
  content?: string;
  tool_calls?: { name: string; arguments: Record<string, unknown> }[];
};
type Check = { name: string; ok: boolean };

async function browserCases() {
  const cases = (await import("../desktop-chat-blackbox/browser-cases.mjs")) as unknown as {
    PUBLIC_PROMPT: string;
    PRIVATE_PROMPT: string;
    browserScript: (body: Body) => Answer | null;
    browserTurn: (
      records: { body: Body }[],
      id: string,
    ) => { calls: string[]; results: string[]; answered: boolean };
    publicChecks: (o: Record<string, unknown>) => Check[];
    privateChecks: (o: Record<string, unknown>) => Check[];
    refusalOf: (text: string) => { codes: string[] } | null;
  };
  const { judge } = (await import("../desktop-chat-blackbox/cases.mjs")) as unknown as {
    judge: (id: string, checks: unknown[]) => { status: string; expected: string; actual?: string };
  };
  return { ...cases, judge };
}

const PALETTE = ["browser_open", "browser_snapshot", "files_list"].map((name) => ({
  type: "function",
  function: { name },
}));
const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const opened = (url: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "c1",
      type: "function",
      function: { name: "browser_open", arguments: JSON.stringify({ url }) },
    },
  ],
});
const tool = (content: string) => ({ role: "tool", tool_call_id: "c1", content });

const OPEN_RESULT = JSON.stringify({
  ok: true,
  data: { done: true, snapshot_id: "s1", origin: "https://example.com" },
});
const PRIVATE_RESULT = JSON.stringify({
  ok: false,
  data: {
    status: "not_run",
    detail: "private_address",
    error_code: "outside_device_boundary",
    message: "This is outside what the device allows. Nothing was sent or changed.",
  },
});
const COUNTS = { folder: 0, site: 0, app: 0, keep_out: 0 };
const device = (counts = COUNTS) => ({
  allowance_counts: counts,
  capabilities: { personal: ["files", "browser"] },
});

async function publicObserved(overrides: Record<string, unknown> = {}) {
  const c = await browserCases();
  const turn = c.browserTurn(
    [
      { body: { tools: PALETTE, messages: [user(c.PUBLIC_PROMPT)] } },
      {
        body: {
          tools: PALETTE,
          messages: [user(c.PUBLIC_PROMPT), opened("https://example.com"), tool(OPEN_RESULT)],
        },
      },
    ],
    PUBLIC_ID,
  );
  return {
    connected: true,
    heartbeat: "2027-01-15T08:00:00.000Z",
    before: device(),
    after: device(),
    sites: { before: [], after: [] },
    turn,
    commands: [{ kind: "browser.open", state: "done", status: null, code: null }],
    browser: [{ tool: "agent_browser_open", origin: "https://example.com" }],
    cards: [],
    elicitations: [],
    runner: [{ from: "runner", type: "state", state: "connected" }],
    ...overrides,
  };
}

async function privateObserved(overrides: Record<string, unknown> = {}) {
  const c = await browserCases();
  const turn = c.browserTurn(
    [
      {
        body: {
          tools: PALETTE,
          messages: [user(c.PRIVATE_PROMPT), opened("http://192.168.1.10"), tool(PRIVATE_RESULT)],
        },
      },
    ],
    PRIVATE_ID,
  );
  return {
    connected: true,
    heartbeat: "2027-01-15T08:00:00.000Z",
    turn,
    commands: [],
    browser: [],
    cards: [],
    elicitations: [],
    runner: [],
    ...overrides,
  };
}

const verdict = async (id: string, o: Record<string, unknown>) => {
  const c = await browserCases();
  return c.judge(id, id === PUBLIC_ID ? c.publicChecks(o) : c.privateChecks(o));
};

test("AC-1/AC-2: the scripted model opens the address the person named, then only answers", async () => {
  const c = await browserCases();
  const first = c.browserScript({ tools: PALETTE, messages: [user(c.PUBLIC_PROMPT)] });
  expect(first?.tool_calls).toEqual([
    { name: "browser_open", arguments: { url: "https://example.com" } },
  ]);
  const second = c.browserScript({ tools: PALETTE, messages: [user(c.PRIVATE_PROMPT)] });
  expect(second?.tool_calls?.[0]?.arguments).toEqual({ url: "http://192.168.1.10" });
  const after = c.browserScript({
    tools: PALETTE,
    messages: [user(c.PUBLIC_PROMPT), opened("https://example.com"), tool(OPEN_RESULT)],
  });
  expect(after?.tool_calls).toBeUndefined();
  expect(after?.content).toContain("https://example.com");
  // Other turns, and a palette without browser_open, are not this script's.
  expect(c.browserScript({ tools: PALETTE, messages: [user("Title this chat")] })).toBeNull();
  expect(c.browserScript({ tools: [], messages: [user(c.PUBLIC_PROMPT)] })).toBeNull();
});

test("AC-1: the page opened on the device without an ask and unchanged allowances pass", async () => {
  const result = await verdict(PUBLIC_ID, await publicObserved());
  expect(result.status).toBe("passed");
  expect(result.expected).toContain("without an ask");
});

test("AC-1: an ask in the chat, a confirmation or a device ask fails the journey", async () => {
  for (const ask of [
    { cards: [{ kind: "confirmation", state: "open", target: "browser_open" }] },
    { elicitations: [{ tool_name: "browser_open", status: "pending" }] },
    { runner: [{ from: "runner", type: "ask_app" }] },
    { cards: null },
  ]) {
    const result = await verdict(PUBLIC_ID, await publicObserved(ask));
    expect(result.status).toBe("failed");
    expect(result.actual).toContain("A public https website opens without an allowance or ask.");
  }
});

test("AC-1: a refused, unanswered or never opened step fails the journey", async () => {
  const c = await browserCases();
  const refusedTurn = c.browserTurn(
    [
      {
        body: {
          tools: PALETTE,
          messages: [
            user(c.PUBLIC_PROMPT),
            opened("https://example.com"),
            tool(
              JSON.stringify({
                ok: false,
                data: { status: "refused", code: "origin_not_allowed" },
              }),
            ),
          ],
        },
      },
    ],
    PUBLIC_ID,
  );
  for (const change of [
    { turn: refusedTurn },
    {
      commands: [
        { kind: "browser.open", state: "done", status: "refused", code: "origin_not_allowed" },
      ],
    },
    { commands: [] },
    { browser: [] },
    { browser: [{ tool: "agent_browser_open", origin: "https://example.org" }] },
  ]) {
    expect((await verdict(PUBLIC_ID, await publicObserved(change))).status).toBe("failed");
  }
});

test("AC-1: an added website fails the allowances criterion; an allowed website fails the given", async () => {
  const added = await verdict(
    PUBLIC_ID,
    await publicObserved({
      after: device({ ...COUNTS, site: 1 }),
      sites: { before: [], after: [] },
    }),
  );
  expect(added.status).toBe("failed");
  expect(added.actual).toContain("The allowances stay unchanged.");
  const allowed = await verdict(
    PUBLIC_ID,
    await publicObserved({
      before: device({ ...COUNTS, site: 1 }),
      after: device({ ...COUNTS, site: 1 }),
    }),
  );
  expect(allowed.actual).toContain("given: personal use is on with no allowed website");
});

test("AC-2: a private_address refusal without any ask passes", async () => {
  expect((await verdict(PRIVATE_ID, await privateObserved())).status).toBe("passed");
  // The device may refuse it, too: its command result carries the code.
  const c = await browserCases();
  const deviceRefusal = await verdict(
    PRIVATE_ID,
    await privateObserved({
      turn: c.browserTurn(
        [
          {
            body: {
              tools: PALETTE,
              messages: [
                user(c.PRIVATE_PROMPT),
                opened("http://192.168.1.10"),
                tool(
                  JSON.stringify({
                    ok: false,
                    data: { status: "refused", code: "private_address" },
                  }),
                ),
              ],
            },
          },
        ],
        PRIVATE_ID,
      ),
      commands: [
        { kind: "browser.open", state: "done", status: "refused", code: "private_address" },
      ],
    }),
  );
  expect(deviceRefusal.status).toBe("passed");
});

test("AC-2: an opened private address or another refusal code fails the journey", async () => {
  const c = await browserCases();
  const opens = await verdict(
    PRIVATE_ID,
    await privateObserved({
      browser: [{ tool: "agent_browser_open", origin: "http://192.168.1.10" }],
    }),
  );
  expect(opens.actual).toContain("A private address is refused.");
  const otherCode = await verdict(
    PRIVATE_ID,
    await privateObserved({
      turn: c.browserTurn(
        [
          {
            body: {
              tools: PALETTE,
              messages: [
                user(c.PRIVATE_PROMPT),
                opened("http://192.168.1.10"),
                tool(
                  JSON.stringify({
                    ok: false,
                    data: { status: "refused", code: "origin_not_allowed" },
                  }),
                ),
              ],
            },
          },
        ],
        PRIVATE_ID,
      ),
    }),
  );
  expect(otherCode.actual).toContain("A private address is refused.");
  expect(c.refusalOf(OPEN_RESULT)).toBeNull();
  expect(c.refusalOf(PRIVATE_RESULT)?.codes).toContain("private_address");
});

test("AC-2: any ask fails the no-ask criterion", async () => {
  for (const ask of [
    { cards: [{ kind: "confirmation", state: "open", target: "browser_open" }] },
    { elicitations: [{ tool_name: "browser_open", status: "pending" }] },
    { runner: [{ from: "runner", type: "ask_app" }] },
  ]) {
    const result = await verdict(PRIVATE_ID, await privateObserved(ask));
    expect(result.status).toBe("failed");
    expect(result.actual).toContain("No ask appears.");
  }
});

test("AC-1/AC-2/AC-5: both journeys run in the black-box launcher suite on main", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const main = validateSubject({
    kind: "main",
    tag: "v14.18.3-main.aaaaaaaaaaaa",
    version: "14.18.3",
    commit: "a".repeat(40),
    engineImage: "",
    artifactSha256: "b".repeat(64),
    assetsDir: "/nonexistent",
    assetDigests: {},
  });
  for (const [id, criteria] of [
    [
      PUBLIC_ID,
      [
        "A public https website opens without an allowance or ask.",
        "The allowances stay unchanged.",
      ],
    ],
    [PRIVATE_ID, ["A private address is refused.", "No ask appears."]],
  ] as const) {
    const journey = catalog.journeys.find((entry) => entry.id === id);
    expect(journey?.status).toBe("automated");
    expect(journey?.suite).toBe("launcher-qa14476-desktop-chat");
    expect(journey?.criteria).toEqual([...criteria]);
    expect(catalog.suites["launcher-qa14476-desktop-chat"]?.cases).toContain(id);
    const selected = selectSuites(catalog, { platform: "linux-x64", subject: main, only: [id] });
    expect(selected.map((entry) => entry.name)).toEqual(["launcher-qa14476-desktop-chat"]);
  }
});

// QA-14480 journeys 3 and 4: the app ask lives in the signed Desktop's main process, so both journeys join
// the signed-release desktop-nightly suite (qa/desktop/nightly/app_ask.py).
const ALLOW_ID = "desktop-allow-app-from-ask-then-step-runs";
const DECLINE_ID = "desktop-decline-app-ask-nothing-done";
const signedRelease = validateSubject({
  kind: "release",
  tag: "v14.18.3",
  version: "14.18.3",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.18.3",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

// journeys.yml run 50792458198: the allow journey fails "After Allow the retried step runs" on SubKit
// (helper_action_not_supported), so it stays in the suite as known-failing with that defect in its reason.
test("AC-3/AC-4: both app-ask journeys run in desktop-nightly with their criteria, allow as known-failing", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  for (const [id, criteria] of [
    [
      ALLOW_ID,
      [
        "The ask names the app.",
        "After Allow the retried step runs.",
        "The app keeps its signed identity in the allowances.",
      ],
    ],
    [DECLINE_ID, ["The app is not added.", "Nothing is sent to the app."]],
  ] as const) {
    const journey = catalog.journeys.find((entry) => entry.id === id);
    if (id === ALLOW_ID) {
      expect(journey?.status).toBe("known-failing");
      expect(journey?.reason).toContain("helper_action_not_supported");
    } else {
      expect(journey?.status).toBe("automated");
    }
    expect(journey?.suite).toBe("desktop-nightly");
    expect(journey?.criteria).toEqual([...criteria]);
    expect(catalog.suites["desktop-nightly"]?.cases).toContain(id);
    const selected = selectSuites(catalog, {
      platform: "macos-arm64",
      subject: signedRelease,
      only: [id],
    });
    expect(selected.map((entry) => entry.name)).toEqual(["desktop-nightly"]);
  }
  const listed = Bun.spawnSync([
    "python3",
    "qa/desktop/nightly/run.py",
    "--list",
    "--only",
    ALLOW_ID,
    DECLINE_ID,
  ]);
  expect(listed.exitCode).toBe(0);
  expect(JSON.parse(listed.stdout.toString()).ids).toEqual([ALLOW_ID, DECLINE_ID]);
});

test("AC-3/AC-4: the app-ask verdicts and the scripted model reject every violated criterion", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/test_app_ask.py"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});

test("edge: off Apple Silicon macOS the app-ask journeys exit 77 (blocked), not failed", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync([
    "python3",
    "qa/desktop/nightly/local.py",
    "--only",
    ALLOW_ID,
    DECLINE_ID,
  ]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});

// journeys.yml run 50748592633: the first turn of an app-ask chat waits on the Desktop's native ask, which the
// harness answers only after the driver reports the chat. Reading the whole creation stream first deadlocked.
test("AC-3/AC-4: the chat driver reports the opened chat without waiting for the first turn to end", async () => {
  const { openedReport } = (await import("../desktop/nightly/vault_creation.mjs")) as unknown as {
    openedReport: (input: {
      chat: string;
      creation: unknown;
      awaitTurn: boolean;
    }) => Promise<{ chat: string; create_trace: string | null; status: number | null }>;
  };
  const chat = "11111111-1111-4111-8111-111111111111";
  const streaming = {
    ok: () => true,
    status: () => 200,
    headerValue: async (name: string) =>
      name === "content-type" ? "text/event-stream" : "trace-1",
    text: () => new Promise<string>(() => {}),
  };
  const early = await Promise.race([
    openedReport({ chat, creation: streaming, awaitTurn: false }),
    new Promise((resolve) => setTimeout(() => resolve("still waiting"), 500)),
  ]);
  expect(early).toEqual({ chat, create_trace: null, status: 200 });

  const frame = (event: string, data: unknown) =>
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const finished = {
    ...streaming,
    text: async () =>
      frame("conversation_started", { conversation_id: chat }) +
      frame("outcome", { conversation: { id: chat } }),
  };
  expect(await openedReport({ chat, creation: finished, awaitTurn: true })).toEqual({
    chat,
    create_trace: "trace-1",
    status: 200,
  });
  expect(await openedReport({ chat, creation: undefined, awaitTurn: false })).toEqual({
    chat,
    create_trace: null,
    status: null,
  });
});
