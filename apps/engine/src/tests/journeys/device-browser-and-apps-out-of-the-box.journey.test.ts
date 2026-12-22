import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { signAssertion } from "../../../../desktop/src/main/runner-key.ts";
import {
  APPS,
  NUMBERS,
  snap,
  windows,
} from "../../../../desktop/src/runner/computer/driver.fixture.ts";
import {
  createFakeHelper,
  type FakeHelper,
} from "../../../../desktop/src/runner/computer/fake-helper.fixture.ts";
import { APP_DENIED_DETAIL } from "../../../../desktop/src/runner/computer/results.ts";
import { runRunner } from "../../../../desktop/src/runner/runner.ts";
import type { ComputerSnapshot } from "../../../../desktop/src/shared/local/computer-allowances.ts";
import type { FilesSnapshot } from "../../../../desktop/src/shared/local/files-allowances.ts";
import type {
  MainToRunner,
  RunnerConfig,
  RunnerToMain,
} from "../../../../desktop/src/shared/local/runner-port.ts";
import {
  issueBrowserSession,
  signBrowserCsrf,
  verifyBrowserSession,
} from "../../auth/browser-session.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { deviceToolSpec } from "../../conversations/core/device-tools/catalog.ts";
import { appendMessage, insertToolCall } from "../../conversations/persistence/index.ts";
import { freshSignals } from "../../conversations/tests/turn-signals.ts";
import { deviceGapNoteFor } from "../../conversations/tools/device-tools/index.ts";
import { executeDeviceTool } from "../../conversations/tools/device-tools/run.ts";
import { wrapTools } from "../../conversations/tools/sdk-wrap.ts";
import { deviceRunners } from "../../db/schema/index.ts";
import { createOrReuseDesktopInstallation } from "../../identity/index.ts";
import { startListener, stopListener } from "../../pubsub/listener.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { makeToolCtx, seedConversation } from "../../test-helpers/seed.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx } from "./setup.ts";

let ctx: JourneyCtx;
let tree: string;
let helper: FakeHelper;
let installationId = "";
let cookie = "";
let csrf = "";
let runnerId = "";
let privateKey = "";
let personal = true;
let capabilities: RunnerConfig["capabilities"] = ["files", "browser"];
let permissions = { accessibility: false, screen: false };
let personAllowsApp = false;
let numbersAllowed = false;
const states: string[] = [];
const fromRunner: RunnerToMain[] = [];
let toRunner: ((message: MainToRunner) => void) | null = null;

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
    apps: [
      { bundle_id: "com.apple.Safari", team_id: null, display: "Safari" },
      ...(numbersAllowed ? [{ bundle_id: NUMBERS, team_id: null, display: "Numbers" }] : []),
    ],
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
  else if (message.type === "ask_app") {
    numbersAllowed = personAllowsApp;
    send({ type: "computer", computer: computer() });
    send({ type: "app_answer", request_id: message.request_id, ok: personAllowsApp });
  } else if (message.type === "sign_assertion")
    send({
      type: "signed",
      request_id: message.request_id,
      signature: signAssertion(privateKey, message.assertion),
    });
  else if (message.type === "idle_query")
    send({ type: "idle", request_id: message.request_id, seconds: null });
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
  const before = states.length;
  toRunner?.({ type: "shutdown" });
  states.length = 0;
  startRunner();
  await waitFor(async () => states.includes("connected"), { sleepMs: 20 });
  expect(before).toBeGreaterThan(0);
}

async function reported(): Promise<{ personal?: string[]; permissions?: Record<string, boolean> }> {
  const [row] = await ctx.db
    .select({ capabilities: deviceRunners.capabilities })
    .from(deviceRunners)
    .where(eq(deviceRunners.id, runnerId));
  return (row?.capabilities ?? {}) as {
    personal?: string[];
    permissions?: Record<string, boolean>;
  };
}

function person(): ResolvedPrincipal {
  return {
    provider: "browser_session",
    kind: "user",
    id: ctx.userId,
    tenant_id: ctx.tenantId,
    roles: ["admin"],
    auth_source: { kind: "browser_session", session_id: "device-out-of-the-box" },
  };
}

async function conversation(message: string): Promise<string> {
  const created = await seedConversation(ctx.db, { tenant_id: ctx.tenantId, owner_id: ctx.userId });
  await appendMessage(ctx.db, ctx.tenantId, created.id, "user", { text: message });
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

async function chatTurn(message: string): Promise<{ tools: string[]; note: string | null }> {
  const conversation_id = await conversation(message);
  const tools = Object.keys(
    await wrapTools(toolCtx(conversation_id), freshSignals(), [], ctx.db, [], {}, person()),
  );
  return { tools, note: await deviceGapNoteFor(ctx.db, toolCtx(conversation_id), person(), tools) };
}

beforeAll(async () => {
  ctx = await createJourneyCtx("device-browser-and-apps-out-of-the-box");
  await startListener({ connectionString: ctx.testDb.url, db: ctx.db });
  tree = realpathSync(mkdtempSync(join(tmpdir(), "device-out-of-the-box-")));
  for (const dir of [join(tree, "home"), join(tree, "data"), join(tree, "browser")])
    mkdirSync(dir, { recursive: true });
  helper = createFakeHelper();
  helper.script({ "list-windows": windows(), "list-apps": APPS, snapshot: snap() });
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  toRunner?.({ type: "shutdown" });
  await stopListener();
  if (tree) rmSync(tree, { recursive: true, force: true });
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("browser and app use in SubKit Desktop work out of the box", () => {
  test("the desktop signs in, enrolls its runner and reports browser with no allowed website", async () => {
    const { installation } = await createOrReuseDesktopInstallation(
      ctx.db,
      ctx.tenantId,
      ctx.userId,
      {
        device_id: "8c4b2f9e-1a7d-4e3b-9c55-0f6d2a1b7e42",
        device_label: "M314-2.local",
      },
    );
    installationId = installation.id;
    const issued = await issueBrowserSession({
      db: ctx.db,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      installationId,
      redirectTo: `/cockpit/i/${installationId}/`,
      via: "desktop_login",
    });
    cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const payload = await verifyBrowserSession(
      decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)),
    );
    if (!payload) throw new Error("desktop session was not issued");
    csrf = await signBrowserCsrf(payload);
    const pair = generateKeyPairSync("ed25519");
    privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const enrolled = await fetch(
      `${ctx.baseUrl}/cockpit/i/${installationId}/api/v1/devices/runner/enroll`,
      {
        method: "POST",
        headers: { cookie, "x-subkit-csrf": csrf, "content-type": "application/json" },
        body: JSON.stringify({
          public_key: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
          runner_version: "14.13.1",
        }),
      },
    );
    expect(enrolled.status).toBe(201);
    runnerId = ((await enrolled.json()) as { device_runner_id: string }).device_runner_id;
    startRunner();
    await waitFor(async () => states.includes("connected"), { sleepMs: 20 });
    await waitFor(async () => (await reported()).personal?.includes("browser") === true, {
      sleepMs: 20,
    });
  });

  test("the chat offers browser tools although no website was allowed", async () => {
    const turn = await chatTurn("Compare the Prime offers for Lipikar Baume Light AP+M");
    expect(turn.tools).toContain("browser_open");
    expect(turn.note ?? "").not.toContain("browser in SubKit Desktop is not ready");
  });

  test("the chat names the missing macOS permissions instead of saying app use is unavailable", async () => {
    const turn = await chatTurn("Open Numbers and read the budget");
    expect(turn.tools).not.toContain("computer_snapshot");
    expect(turn.note).toContain("Accessibility and Screen Recording");
  });

  test("an app that is not allowed yet makes the desktop ask the person, and the step waits for the answer", async () => {
    permissions = { accessibility: true, screen: true };
    capabilities = ["files", "browser", "computer"];
    await restartRunner();
    await waitFor(async () => (await reported()).personal?.includes("computer") === true, {
      sleepMs: 20,
    });
    const conversation_id = await conversation("Read the total in the Budget window of Numbers");
    const step = async (name: string, input: Record<string, unknown>) => {
      const tool_call_id = await insertToolCall(ctx.db, {
        tenant_id: ctx.tenantId,
        conversation_id,
        tool: name,
        input,
        approval_required: false,
      });
      const spec = deviceToolSpec(name);
      if (!spec) throw new Error(name);
      return JSON.stringify(
        await executeDeviceTool(ctx.db, spec, toolCtx(conversation_id, tool_call_id), input),
      );
    };
    const listing = await step("computer_apps", {});
    expect(listing).toContain("needs_allowance");
    expect(listing).toContain(NUMBERS);
    expect(listing).not.toContain("Budget");
    expect(listing).toContain("w-1");
    const asked = () =>
      fromRunner.filter((message) => message.type === "ask_app" && message.bundle_id === NUMBERS);
    const denied = await step("computer_snapshot", { window_id: "w-1" });
    expect(denied).toContain("outside_allowance");
    expect(denied).toContain(APP_DENIED_DETAIL);
    expect(asked()).toHaveLength(1);
    personAllowsApp = true;
    const allowed = await step("computer_snapshot", { window_id: "w-1" });
    expect(allowed).not.toContain("outside_allowance");
    expect(allowed).toContain("Budget");
    expect(asked()).toHaveLength(2);
  });

  test("with personal use off, the chat says to turn it on", async () => {
    personal = false;
    await restartRunner();
    await waitFor(async () => (await reported()).personal?.length === 0, { sleepMs: 20 });
    const turn = await chatTurn("Open amazon.de");
    expect(turn.tools).not.toContain("browser_open");
    expect(turn.note).toContain("Personal use is off");
  });

  test("with SubKit Desktop offline, the chat says to open it", async () => {
    toRunner?.({ type: "shutdown" });
    await ctx.db
      .update(deviceRunners)
      .set({ last_heartbeat_at: sql`now() - interval '1 day'` })
      .where(eq(deviceRunners.id, runnerId));
    const turn = await chatTurn("Open amazon.de");
    expect(turn.tools).not.toContain("browser_open");
    expect(turn.note).toContain("offline");
  });
});
