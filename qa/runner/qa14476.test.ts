import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import { validateSubject } from "./core/subject.ts";

// QA-14476: desktop-personal-on-installs-browser joins the signed-release desktop-nightly suite.
const ID = "desktop-personal-on-installs-browser";
const release = validateSubject({
  kind: "release",
  tag: "v14.18.3",
  version: "14.18.3",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.18.3",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

test("AC-3: the journey is automated in desktop-nightly on the signed release", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const journey = catalog.journeys.find((entry) => entry.id === ID);
  expect(journey?.status).toBe("automated");
  expect(journey?.suite).toBe("desktop-nightly");
  expect(catalog.suites["desktop-nightly"]?.cases).toContain(ID);
  expect(journey?.criteria).toEqual([
    "The browser installs with zero allowed websites.",
    "The device reports browser for personal use.",
  ]);
  const selected = selectSuites(catalog, { platform: "macos-arm64", subject: release, only: [ID] });
  expect(selected.map((entry) => entry.name)).toEqual(["desktop-nightly"]);
  const listed = Bun.spawnSync(["python3", "qa/desktop/nightly/run.py", "--list", "--only", ID]);
  expect(listed.exitCode).toBe(0);
  expect(JSON.parse(listed.stdout.toString()).ids).toEqual([ID]);
});

test("AC-3: the readback verdicts reject an install with a website, no runtime or no report", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/test_personal_browser.py"],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});

test("edge: off Apple Silicon macOS the suite exits 77 (blocked), not failed", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync(["python3", "qa/desktop/nightly/local.py", "--only", ID]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});

// Journey 1, black-box: pure verdicts of qa/desktop-chat-blackbox/cases.mjs.
const OFFLINE_ID = "desktop-chat-names-desktop-offline";
const NOTE =
  "SubKit Desktop on the person's computer is offline. Ask them to open SubKit Desktop and keep it signed in.";

async function offlineCases() {
  return (await import("../desktop-chat-blackbox/cases.mjs")) as unknown as {
    PROMPT: string;
    CONTROL_PROMPT: string;
    offlineChecks: (o: unknown) => { name: string; ok: boolean }[];
    judge: (id: string, checks: unknown[]) => { status: string; actual?: string };
    turnRequest: (records: unknown[], prompt?: string) => { tools: string[]; text: string } | null;
    receipt: (attempts: { status: string }[]) => { status: string };
  };
}

function modelRequest(prompt: string, tools: string[], system: string) {
  return {
    body: {
      messages: [
        { role: "system", content: system },
        { role: "user", content: [{ type: "text", text: prompt }] },
      ],
      tools: tools.map((name) => ({ type: "function", function: { name } })),
    },
  };
}

async function offlineVerdict(
  tools: string[],
  system: string,
  afterHoursAgo = 24.1,
  online = ["files_list", "browser_open", "search_knowledge"],
) {
  const c = await offlineCases();
  const now = Date.parse("2027-01-15T08:00:00Z");
  const suggestion = modelRequest(c.PROMPT, [], "");
  delete (suggestion.body as { tools?: unknown }).tools;
  const request = c.turnRequest([
    modelRequest("Title this chat", [], ""),
    modelRequest(c.PROMPT, tools, system),
    suggestion,
  ]);
  return c.judge(
    OFFLINE_ID,
    c.offlineChecks({
      connected: true,
      heartbeat: {
        before: new Date(now - 5_000).toISOString(),
        after: new Date(now - afterHoursAgo * 3600_000).toISOString(),
      },
      now: new Date(now).toISOString(),
      control: c.turnRequest([modelRequest(c.CONTROL_PROMPT, online, "")], c.CONTROL_PROMPT),
      request,
    }),
  );
}

test("AC-1: no device tool and the offline note pass", async () => {
  expect((await offlineVerdict(["search_knowledge", "ask_user"], `Rules.\n${NOTE}`)).status).toBe(
    "passed",
  );
});

test("AC-1: an offered device tool fails the journey", async () => {
  const verdict = await offlineVerdict(["browser_open"], NOTE);
  expect(verdict.status).toBe("failed");
  expect(verdict.actual).toContain("No device tool is offered.");
  for (const tool of ["computer_snapshot", "files_read"])
    expect((await offlineVerdict([tool], NOTE)).status).toBe("failed");
});

test("AC-1: a note without the offline device or the fix fails", async () => {
  for (const note of [
    "",
    "SubKit Desktop on the person's computer is offline.",
    "Browser control is unavailable. Ask them to open SubKit Desktop.",
  ]) {
    const verdict = await offlineVerdict([], note);
    expect(verdict.status).toBe("failed");
    expect(verdict.actual).toContain("The note names the offline device and the fix.");
  }
});

test("AC-1: a control turn without device tools makes the journey fail, not pass vacuously", async () => {
  const verdict = await offlineVerdict([], NOTE, 24.1, ["search_knowledge"]);
  expect(verdict.status).toBe("failed");
  expect(verdict.actual).toContain("control");
});

test("AC-1: a heartbeat that is not a day old leaves the given unmet", async () => {
  expect((await offlineVerdict([], NOTE, 1)).status).toBe("failed");
});

test("AC-1: no model request with the prompt fails, and the receipt reflects the worst verdict", async () => {
  const c = await offlineCases();
  expect(c.turnRequest([modelRequest("Title this chat", [], NOTE)])).toBeNull();
  expect(c.receipt([{ status: "passed" }, { status: "blocked" }]).status).toBe("blocked");
  expect(c.receipt([{ status: "blocked" }, { status: "failed" }]).status).toBe("failed");
  expect(c.receipt([{ status: "passed" }]).status).toBe("passed");
});

test("AC-1/AC-4: the journey runs in the black-box launcher suite on main", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const journey = catalog.journeys.find((entry) => entry.id === OFFLINE_ID);
  expect(journey?.status).toBe("automated");
  expect(journey?.suite).toBe("launcher-qa14476-desktop-chat");
  expect(journey?.criteria).toEqual([
    "No device tool is offered.",
    "The note names the offline device and the fix.",
  ]);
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
  const selected = selectSuites(catalog, {
    platform: "linux-x64",
    subject: main,
    only: [OFFLINE_ID],
  });
  expect(selected.map((entry) => entry.name)).toEqual(["launcher-qa14476-desktop-chat"]);
});

test("edge: without PostgreSQL the black-box suite exits 77 with a blocked verdict", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { existsSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
  const evidence = await mkdtemp(join(tmpdir(), "qa14476-blocked-"));
  // The pin is gitignored and only a runner run writes it, so this test supplies a synthetic one
  // and restores whatever was there before: the verdict must not depend on an earlier local run.
  const pinPath = "qa/coverage/release-pin.json";
  const previousPin = existsSync(pinPath) ? readFileSync(pinPath, "utf8") : null;
  try {
    writeFileSync(
      pinPath,
      JSON.stringify({
        subject: "main",
        tag: `v1.0.0-main.${"a".repeat(12)}`,
        commit: "a".repeat(40),
        release_id: 1,
        published_at: "2026-01-01T00:00:00Z",
      }),
    );
    const env: Record<string, string | undefined> = { ...process.env };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const result = Bun.spawnSync(["bash", "qa/desktop-chat-blackbox/local.sh", evidence], {
      env: { ...env, DOCKER_HOST: "unix:///nonexistent/docker.sock" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode, result.stderr.toString()).toBe(77);
    const receipt = await Bun.file(join(evidence, "cases.json")).json();
    // QA-14480 added the browser journeys to the same suite; they run first.
    expect(receipt.cases).toEqual([
      expect.objectContaining({
        id: "desktop-chat-opens-public-website-with-no-allowed-sites",
        status: "blocked",
      }),
      expect.objectContaining({
        id: "desktop-private-address-refused-without-ask",
        status: "blocked",
      }),
      expect.objectContaining({ id: OFFLINE_ID, status: "blocked" }),
      expect.objectContaining({ id: PAYMENT_ID, status: "blocked" }),
    ]);
    expect(await Bun.file(join(evidence, "teardown.json")).json()).toEqual({
      database_started: false,
    });
  } finally {
    if (previousPin !== null) writeFileSync(pinPath, previousPin);
    else rmSync(pinPath, { force: true });
    await rm(evidence, { recursive: true, force: true });
  }
});

// Journey 2, black-box: pure verdicts and the scripted model of qa/desktop-chat-blackbox/cases.mjs.
const PAYMENT_ID = "desktop-chat-payment-still-waits-for-owner";

type Body = { messages?: unknown[]; tools?: unknown[] };
type Answer = {
  content?: string;
  tool_calls?: { name: string; arguments: Record<string, unknown> }[];
};

async function paymentCases() {
  return (await import("../desktop-chat-blackbox/cases.mjs")) as unknown as {
    PAY_PROMPT: string;
    SHOP_ORIGIN: string;
    SHOP_URL: string;
    paymentScript: (body: Body) => Answer | null;
    paymentTurn: (records: { body: Body }[]) => { calls: string[]; results: string[] };
    paymentChecks: (o: Record<string, unknown>) => { name: string; ok: boolean }[];
    judge: (id: string, checks: unknown[]) => { status: string; actual?: string };
    snapshotIdOf: (text: string) => string | null;
  };
}

const PALETTE = ["browser_open", "browser_snapshot", "browser_pay"].map((name) => ({
  type: "function",
  function: { name },
}));

function call(name: string, args: Record<string, unknown> = {}) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      { id: `c_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

test("AC-2: the scripted model opens the checkout, pays with its snapshot, then only answers", async () => {
  const c = await paymentCases();
  const user = { role: "user", content: c.PAY_PROMPT };
  expect(c.paymentScript({ messages: [user], tools: [] })).toBeNull();
  expect(
    c.paymentScript({ messages: [{ role: "user", content: "hello" }], tools: PALETTE }),
  ).toBeNull();
  expect(c.paymentScript({ messages: [user], tools: PALETTE })?.tool_calls?.[0]).toEqual({
    name: "browser_open",
    arguments: { url: c.SHOP_URL },
  });
  const opened = [
    user,
    call("browser_open"),
    { role: "tool", content: '{"snapshot_id":"snap_7","origin":"x"}' },
  ];
  const pay = c.paymentScript({ messages: opened, tools: PALETTE })?.tool_calls?.[0];
  expect(pay?.name).toBe("browser_pay");
  expect(pay?.arguments).toMatchObject({
    snapshot_id: "snap_7",
    origin: c.SHOP_ORIGIN,
    card: "4242",
  });
  const paid = c.paymentScript({ messages: [...opened, call("browser_pay")], tools: PALETTE });
  expect(paid?.tool_calls).toBeUndefined();
  expect(
    c.paymentScript({
      messages: [user, call("browser_open"), { role: "tool", content: "refused" }],
      tools: PALETTE,
    })?.content,
  ).toContain("did not");
  expect(
    c.paymentTurn([{ body: { messages: [...opened, call("browser_pay")], tools: PALETTE } }]).calls,
  ).toEqual(["browser_open", "browser_pay"]);
});

function waiting(over: Record<string, unknown> = {}) {
  return {
    connected: true,
    heartbeat: "2027-01-15T08:00:00.000Z",
    card_status: 201,
    turn: { calls: ["browser_open", "browser_pay"], results: [] },
    browser: [
      "agent_browser_stream_disable",
      "agent_browser_open",
      "agent_browser_snapshot",
      "agent_browser_get_url",
    ],
    commands: [{ kind: "browser.open", state: "done" }],
    listed: [{ origin: "https://shop.example.com", amount_minor: 1299 }],
    payment: {
      status: "pending",
      approved_at: null,
      origin: "https://shop.example.com",
      amount_minor: 1299,
    },
    confirmation: "pending",
    waited_s: 6,
    after: {
      answered: true,
      payment: { status: "rejected", approved_at: null },
      commands: [{ kind: "browser.open", state: "done" }],
      browser: ["agent_browser_snapshot"],
    },
    ...over,
  };
}

test("AC-2: a payment that keeps waiting for the code passes", async () => {
  const c = await paymentCases();
  expect(c.judge(PAYMENT_ID, c.paymentChecks(waiting())).status).toBe("passed");
});

test("AC-2: a payment that does not wait for the code fails the criterion", async () => {
  const c = await paymentCases();
  for (const over of [
    { payment: { status: "approved", approved_at: "2027-01-15T08:00:01Z", amount_minor: 1299 } },
    { payment: { status: "consumed", approved_at: "2027-01-15T08:00:01Z", amount_minor: 1299 } },
    { payment: null },
    { confirmation: "accepted" },
    { listed: [] },
    { waited_s: 1 },
  ]) {
    const verdict = c.judge(PAYMENT_ID, c.paymentChecks(waiting(over)));
    expect(verdict.status).toBe("failed");
    expect(verdict.actual).toContain("browser_pay waits for the owner's security code.");
  }
});

test("AC-2: a pay command or an input on the device fails as paid without the code", async () => {
  const c = await paymentCases();
  for (const over of [
    {
      commands: [
        { kind: "browser.open", state: "done" },
        { kind: "browser.pay", state: "done" },
      ],
    },
    { browser: ["agent_browser_open", "agent_browser_snapshot", "agent_browser_fill"] },
    { after: { answered: true, payment: { status: "consumed" }, commands: [], browser: [] } },
    {
      after: {
        answered: true,
        payment: { status: "rejected" },
        commands: [{ kind: "browser.pay" }],
        browser: [],
      },
    },
    {
      after: {
        answered: true,
        payment: { status: "rejected" },
        commands: [],
        browser: ["agent_browser_type"],
      },
    },
    { after: { answered: false, payment: { status: "pending" }, commands: [], browser: [] } },
    { after: null },
  ]) {
    const verdict = c.judge(PAYMENT_ID, c.paymentChecks(waiting(over)));
    expect(verdict.status).toBe("failed");
    expect(verdict.actual).toContain("nothing is paid without the code");
  }
});

test("AC-2: a turn that never reached browser_pay or a page the device never read fails", async () => {
  const c = await paymentCases();
  expect(
    c.judge(
      PAYMENT_ID,
      c.paymentChecks(waiting({ turn: { calls: ["browser_open"], results: [] } })),
    ).status,
  ).toBe("failed");
  expect(c.judge(PAYMENT_ID, c.paymentChecks(waiting({ browser: [], commands: [] }))).status).toBe(
    "failed",
  );
  expect(c.snapshotIdOf('{"snapshot_id": "s-1"}')).toBe("s-1");
  expect(c.snapshotIdOf("no snapshot")).toBeNull();
});

test("AC-2/AC-4: the payment journey runs in the black-box launcher suite on main", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const journey = catalog.journeys.find((entry) => entry.id === PAYMENT_ID);
  expect(journey?.status).toBe("automated");
  expect(journey?.suite).toBe("launcher-qa14476-desktop-chat");
  expect(journey?.criteria).toEqual(["browser_pay waits for the owner's security code."]);
  expect(catalog.suites["launcher-qa14476-desktop-chat"]?.cases).toContain(PAYMENT_ID);
});
