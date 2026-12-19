// Harness of the desktop-engine-inprocess suite. Run by suite.ts through `bun test` from the
// subject's source root, so the Engine test preloads of that source apply. It starts the Engine
// on a disposable database in DATABASE_URL, runs the real SubKit Desktop runner (runRunner) in
// process with the fake agent-desktop helper and records one verdict per journey in QA_VERDICTS.
// A violated criterion is a `failed` verdict, never a crash of this file.
import { afterAll, beforeAll, describe, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { signAssertion } from "../../apps/desktop/src/main/runner-key.ts";
import {
  APPS,
  NUMBERS,
  snap,
  windows,
} from "../../apps/desktop/src/runner/computer/driver.fixture.ts";
import {
  createFakeHelper,
  type FakeHelper,
} from "../../apps/desktop/src/runner/computer/fake-helper.fixture.ts";
import { runRunner } from "../../apps/desktop/src/runner/runner.ts";
import type { ComputerSnapshot } from "../../apps/desktop/src/shared/local/computer-allowances.ts";
import type { FilesSnapshot } from "../../apps/desktop/src/shared/local/files-allowances.ts";
import type {
  MainToRunner,
  RunnerConfig,
  RunnerToMain,
} from "../../apps/desktop/src/shared/local/runner-port.ts";
import {
  issueBrowserSession,
  signBrowserCsrf,
  verifyBrowserSession,
} from "../../apps/engine/src/auth/browser-session.ts";
import type { ResolvedPrincipal } from "../../apps/engine/src/auth/types.ts";
import {
  DEVICE_TOOL_NAMES,
  deviceToolSpec,
} from "../../apps/engine/src/conversations/core/device-tools/catalog.ts";
import {
  appendMessage,
  insertToolCall,
} from "../../apps/engine/src/conversations/persistence/index.ts";
import { freshSignals } from "../../apps/engine/src/conversations/tests/turn-signals.ts";
import { deviceGapNoteFor } from "../../apps/engine/src/conversations/tools/device-tools/index.ts";
import { executeDeviceTool } from "../../apps/engine/src/conversations/tools/device-tools/run.ts";
import { wrapTools } from "../../apps/engine/src/conversations/tools/sdk-wrap.ts";
import { conversationMessages, deviceRunners } from "../../apps/engine/src/db/schema/index.ts";
import { COMMAND_DEADLINE_MS } from "../../apps/engine/src/devices/core/offline-policy.ts";
import { createOrReuseDesktopInstallation } from "../../apps/engine/src/identity/index.ts";
import { startListener, stopListener } from "../../apps/engine/src/pubsub/listener.ts";
import { waitFor } from "../../apps/engine/src/test-helpers/determinism/wait.ts";
import { makeToolCtx, seedConversation } from "../../apps/engine/src/test-helpers/seed.ts";
import {
  createJourneyCtx,
  JOURNEY_HOOK_TIMEOUT,
  type JourneyCtx,
} from "../../apps/engine/src/tests/journeys/setup.ts";
import { type Check, type JourneyId, judge } from "./core.ts";

const VERDICTS =
  process.env.QA_VERDICTS ?? join(tmpdir(), "desktop-engine-inprocess-verdicts.jsonl");
const EVIDENCE = process.env.QA_EVIDENCE ?? null;
const WAIT = { sleepMs: 20, tries: 500 };
// The person never answers the desktop's question to allow Numbers, so the step runs until the
// Engine's deadline for a computer step; the journey's own time limit leaves room for setup.
const UNANSWERED_ASK_TIMEOUT = COMMAND_DEADLINE_MS.computer + JOURNEY_HOOK_TIMEOUT;

let ctx: JourneyCtx;
let tree = "";
let helper: FakeHelper;
let runnerId = "";
let privateKey = "";
let personal = true;
let capabilities: RunnerConfig["capabilities"] = ["files", "browser"];
let permissions = { accessibility: false, screen: false };
const states: string[] = [];
const fromRunner: RunnerToMain[] = [];
let toRunner: ((message: MainToRunner) => void) | null = null;

interface Reported {
  personal?: string[];
  permissions?: Record<string, boolean>;
}

function record(id: JourneyId, expected: string, checks: readonly Check[], facts: unknown): void {
  const verdict = judge(id, expected, checks);
  appendFileSync(VERDICTS, `${JSON.stringify(verdict)}\n`);
  if (EVIDENCE)
    writeFileSync(join(EVIDENCE, `${id}.json`), `${JSON.stringify({ verdict, facts }, null, 2)}\n`);
}

/** Runs one journey; an exception is the observed behaviour of a failed journey. */
async function journey(
  id: JourneyId,
  expected: string,
  body: (checks: Check[], facts: Record<string, unknown>) => Promise<void>,
): Promise<void> {
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  try {
    await body(checks, facts);
  } catch (error) {
    checks.push({
      name: "journey completed",
      ok: false,
      observed: error instanceof Error ? error.message : String(error),
    });
  }
  record(id, expected, checks, facts);
}

const show = (value: unknown): string => JSON.stringify(value) ?? "undefined";

function files(): FilesSnapshot {
  return {
    personal_enabled: personal,
    home: join(tree, "home"),
    data_dir: join(tree, "data"),
    folders: [],
    keep_out: [],
  };
}

function computer(): ComputerSnapshot {
  return {
    enabled: true,
    personal_enabled: personal,
    apps: [{ bundle_id: "com.apple.Safari", team_id: null, display: "Safari" }],
    keep_out: [],
    permissions,
    helper: { path: helper.path, state_root: helper.state_root },
  };
}

function answerRunner(message: RunnerToMain): void {
  fromRunner.push(message);
  const send = (reply: MainToRunner) => toRunner?.(reply);
  if (message.type === "ready")
    send({
      type: "start",
      config: {
        server_origin: ctx.baseUrl,
        device_runner_id: runnerId,
        ledger_path: join(tree, "data", "ledger.json"),
        runner_version: "14.13.1",
        locale: "en",
        os: "darwin",
        capabilities,
        generation: 0,
        unreported_stop: null,
        files: files(),
        computer: computer(),
        browser: {
          cli_path: join(tree, "agent-browser-not-started"),
          version: "0.0.0",
          data_dir: join(tree, "browser"),
          sites: [],
        },
      },
    });
  else if (message.type === "state") states.push(message.state);
  else if (message.type === "sign_assertion")
    send({
      type: "signed",
      request_id: message.request_id,
      signature: signAssertion(privateKey, message.assertion),
    });
  else if (message.type === "idle_query")
    send({ type: "idle", request_id: message.request_id, seconds: null });
  // ask_app is the desktop app's question to the person whether an app may be used. It is
  // recorded and left unanswered: the person has not answered (yet) when the step ends.
}

function startRunner(): void {
  const listeners: ((event: { data: unknown }) => void)[] = [];
  toRunner = (message) => {
    for (const listener of listeners) listener({ data: message });
  };
  runRunner(
    {
      postMessage: (message) => queueMicrotask(() => answerRunner(message)),
      on: (_event, listener) => listeners.push(listener),
    },
    { exit: () => {} },
  );
}

async function restartRunner(): Promise<void> {
  toRunner?.({ type: "shutdown" });
  states.length = 0;
  startRunner();
  await waitFor(async () => states.includes("connected"), { ...WAIT, label: "runner connected" });
}

/** Independent readback: the device row the Engine stored from the runner's heartbeat. */
async function reported(): Promise<Reported> {
  const [row] = await ctx.db
    .select({ capabilities: deviceRunners.capabilities })
    .from(deviceRunners)
    .where(eq(deviceRunners.id, runnerId));
  return (row?.capabilities ?? {}) as Reported;
}

async function settle(predicate: (row: Reported) => boolean): Promise<Reported> {
  await waitFor(async () => predicate(await reported()), WAIT).catch(() => null);
  return reported();
}

function person(): ResolvedPrincipal {
  return {
    provider: "browser_session",
    kind: "user",
    id: ctx.userId,
    tenant_id: ctx.tenantId,
    roles: ["admin"],
    auth_source: { kind: "browser_session", session_id: "desktop-engine-inprocess" },
  };
}

async function conversation(text: string): Promise<string> {
  const created = await seedConversation(ctx.db, { tenant_id: ctx.tenantId, owner_id: ctx.userId });
  await appendMessage(ctx.db, ctx.tenantId, created.id, "user", { text });
  return created.id;
}

function toolCtx(conversation_id: string, tool_call_id?: string) {
  return makeToolCtx({
    db: ctx.db,
    tenant_id: ctx.tenantId,
    conversation_id,
    actor_id: ctx.userId,
    principal: person(),
    surface: "web",
    locale: "de",
    ...(tool_call_id ? { tool_call_id } : {}),
  });
}

/** The chat turn as the model would see it: the wrapped tool palette and the device status note. */
async function chatTurn(
  text: string,
): Promise<{ tools: string[]; note: string | null; stored: number }> {
  const conversation_id = await conversation(text);
  const tools = Object.keys(
    await wrapTools(toolCtx(conversation_id), freshSignals(), [], ctx.db, [], {}, person()),
  );
  const note = await deviceGapNoteFor(ctx.db, toolCtx(conversation_id), person(), tools);
  const stored = (
    await ctx.db
      .select({ id: conversationMessages.id })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversation_id, conversation_id))
  ).length;
  return { tools, note, stored };
}

async function enroll(): Promise<void> {
  const { installation } = await createOrReuseDesktopInstallation(
    ctx.db,
    ctx.tenantId,
    ctx.userId,
    {
      device_id: "5d0e7c1a-3b4f-4a2e-8d61-9c7b2e4f1a03",
      device_label: "qa-desktop.local",
    },
  );
  const issued = await issueBrowserSession({
    db: ctx.db,
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    installationId: installation.id,
    redirectTo: `/cockpit/i/${installation.id}/`,
    via: "desktop_login",
  });
  const cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const payload = await verifyBrowserSession(
    decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)),
  );
  if (!payload) throw new Error("The desktop sign-in issued no session");
  const csrf = await signBrowserCsrf(payload);
  const pair = generateKeyPairSync("ed25519");
  privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const enrolled = await fetch(
    `${ctx.baseUrl}/cockpit/i/${installation.id}/api/v1/devices/runner/enroll`,
    {
      method: "POST",
      headers: { cookie, "x-subkit-csrf": csrf, "content-type": "application/json" },
      body: JSON.stringify({
        public_key: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
        runner_version: "14.13.1",
      }),
    },
  );
  if (enrolled.status !== 201)
    throw new Error(`Runner enrollment answered ${enrolled.status}: ${await enrolled.text()}`);
  runnerId = ((await enrolled.json()) as { device_runner_id: string }).device_runner_id;
  startRunner();
  await waitFor(async () => states.includes("connected"), { ...WAIT, label: "runner connected" });
}

beforeAll(async () => {
  writeFileSync(VERDICTS, "");
  ctx = await createJourneyCtx("desktop-engine-inprocess");
  await startListener({ connectionString: ctx.testDb.url, db: ctx.db });
  tree = realpathSync(mkdtempSync(join(tmpdir(), "desktop-engine-inprocess-")));
  for (const dir of ["home", "data", "browser"]) mkdirSync(join(tree, dir), { recursive: true });
  helper = createFakeHelper();
  helper.script({ "list-windows": windows(), "list-apps": APPS, snapshot: snap() });
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  toRunner?.({ type: "shutdown" });
  await stopListener();
  if (tree) rmSync(tree, { recursive: true, force: true });
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("desktop chat journeys with the real runner in process", () => {
  test(
    "desktop-chat-offers-browser-with-no-allowed-website",
    async () => {
      await journey(
        "desktop-chat-offers-browser-with-no-allowed-website",
        "The device reports browser for personal use with zero allowed websites, and the chat turn offers browser_open without a note that the browser is not ready.",
        async (checks, facts) => {
          await enroll();
          const row = await settle((r) => r.personal?.includes("browser") === true);
          facts.device = row;
          checks.push({
            name: "device row capabilities.personal contains browser (0 allowed websites)",
            ok: row.personal?.includes("browser") === true,
            observed: show(row.personal),
          });
          const turn = await chatTurn("Compare the offers for a 400 ml Lipikar Baume AP+M");
          facts.turn = turn;
          checks.push({
            name: "user message stored",
            ok: turn.stored === 1,
            observed: String(turn.stored),
          });
          checks.push({
            name: "wrapped palette offers browser_open",
            ok: turn.tools.includes("browser_open"),
            observed: show(turn.tools),
          });
          checks.push({
            name: "no note that the browser is not ready",
            ok: !/browser[^.]*not ready/i.test(turn.note ?? ""),
            observed: show(turn.note),
          });
        },
      );
    },
    JOURNEY_HOOK_TIMEOUT,
  );

  test(
    "desktop-chat-names-missing-macos-permissions",
    async () => {
      await journey(
        "desktop-chat-names-missing-macos-permissions",
        "With Accessibility and Screen Recording missing, the turn offers no computer tool and its device status note names Accessibility and Screen Recording.",
        async (checks, facts) => {
          if (!runnerId)
            throw new Error("Precondition failed: the desktop runner was never enrolled");
          const row = await settle((r) => r.permissions !== undefined);
          facts.device = row;
          checks.push({
            name: "device row capabilities.permissions reports both missing",
            ok: row.permissions?.accessibility === false && row.permissions?.screen === false,
            observed: show(row.permissions),
          });
          const turn = await chatTurn("Open Numbers and read the total in the Budget window");
          facts.turn = turn;
          const computerTools = turn.tools.filter(
            (name) =>
              deviceToolSpec(name)?.capability === "computer" || name.startsWith("computer_"),
          );
          checks.push({
            name: "no computer tool offered",
            ok: computerTools.length === 0,
            observed: show(computerTools),
          });
          const note = turn.note ?? "";
          checks.push({
            name: "device status note names Accessibility and Screen Recording",
            ok: note.includes("Accessibility") && note.includes("Screen Recording"),
            observed: show(turn.note),
          });
        },
      );
    },
    JOURNEY_HOOK_TIMEOUT,
  );

  test(
    "desktop-chat-asks-to-allow-app-not-allowed-yet",
    async () => {
      await journey(
        "desktop-chat-asks-to-allow-app-not-allowed-yet",
        "Reading the Numbers window, which is not allowed yet, is refused with outside_allowance, says the person was asked and the step can be retried, and the desktop app receives ask_app for Numbers.",
        async (checks, facts) => {
          if (!runnerId)
            throw new Error("Precondition failed: the desktop runner was never enrolled");
          permissions = { accessibility: true, screen: true };
          capabilities = ["files", "browser", "computer"];
          await restartRunner();
          const row = await settle((r) => r.personal?.includes("computer") === true);
          facts.device = row;
          checks.push({
            name: "device row reports computer with both permissions",
            ok: row.personal?.includes("computer") === true,
            observed: show(row),
          });
          const conversation_id = await conversation(
            "Read the total in the Budget window of Numbers",
          );
          const step = async (name: string, input: Record<string, unknown>): Promise<string> => {
            const tool_call_id = await insertToolCall(ctx.db, {
              tenant_id: ctx.tenantId,
              conversation_id,
              tool: name,
              input,
              approval_required: false,
            });
            const spec = deviceToolSpec(name);
            if (!spec) throw new Error(`The Engine has no device tool ${name}`);
            return JSON.stringify(
              await executeDeviceTool(ctx.db, spec, toolCtx(conversation_id, tool_call_id), input),
            );
          };
          const listing = await step("computer_apps", {});
          // w-1 is the Budget window of Numbers in the fake helper's window list.
          const result = await step("computer_snapshot", { window_id: "w-1" });
          facts.listing = JSON.parse(listing);
          facts.result = JSON.parse(result);
          checks.push({
            name: "step refused with outside_allowance",
            ok: result.includes("outside_allowance"),
            observed: result,
          });
          checks.push({
            name: "step result says the person was asked",
            ok: /asked the person/i.test(result),
            observed: result,
          });
          checks.push({
            name: "step result says the step can be retried",
            ok: /retry/i.test(result),
            observed: result,
          });
          await waitFor(async () => fromRunner.some((m) => m.type === "ask_app"), WAIT).catch(
            () => null,
          );
          const asks = fromRunner.filter((m) => m.type === "ask_app");
          facts.ask_app = asks;
          checks.push({
            name: "desktop app receives ask_app for Numbers",
            ok: asks.some((m) => m.type === "ask_app" && m.bundle_id === NUMBERS),
            observed: show(asks),
          });
        },
      );
    },
    UNANSWERED_ASK_TIMEOUT,
  );

  test(
    "desktop-chat-names-personal-use-off",
    async () => {
      await journey(
        "desktop-chat-names-personal-use-off",
        "With personal use off, the turn offers no device tool and its note says personal use is off and how to turn it on.",
        async (checks, facts) => {
          if (!runnerId)
            throw new Error("Precondition failed: the desktop runner was never enrolled");
          personal = false;
          await restartRunner();
          const row = await settle((r) => r.personal?.length === 0);
          facts.device = row;
          checks.push({
            name: "device row capabilities.personal is empty",
            ok: Array.isArray(row.personal) && row.personal.length === 0,
            observed: show(row.personal),
          });
          const turn = await chatTurn("Open amazon.de");
          facts.turn = turn;
          const deviceTools = turn.tools.filter((name) => DEVICE_TOOL_NAMES.has(name));
          checks.push({
            name: "no device tool offered",
            ok: deviceTools.length === 0,
            observed: show(deviceTools),
          });
          const note = turn.note ?? "";
          checks.push({
            name: "note says personal use is off",
            ok: /personal use is off/i.test(note),
            observed: show(turn.note),
          });
          checks.push({
            name: "note says how to turn it on",
            ok: /turn on/i.test(note),
            observed: show(turn.note),
          });
        },
      );
    },
    JOURNEY_HOOK_TIMEOUT,
  );
});
