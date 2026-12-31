import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localLayout } from "../shared/local/supervisor-model.ts";
import { fakeLocalRuntime, until } from "./local-runtime.fixture.ts";

let available = true;
let decrypts = true;

mock.module("electron", () => ({
  dialog: {},
  shell: {},
  powerMonitor: { on: () => {}, isOnBatteryPower: () => false },
  safeStorage: {
    isEncryptionAvailable: () => available,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (sealed: Buffer) => {
      if (!decrypts || sealed.toString() === "lost") throw new Error("decrypt failed");
      return sealed.toString();
    },
  },
}));

const real = { platform: process.platform, arch: process.arch, shell: process.env.SHELL };
Object.defineProperty(process, "platform", { value: "darwin" });
Object.defineProperty(process, "arch", { value: "arm64" });
process.env.SHELL = "/usr/bin/true";

const { LocalWorkspaceController } = await import("./local-workspace.ts");
const { SecretVault } = await import("./vault.ts");

let userData = "";
let controllers: InstanceType<typeof LocalWorkspaceController>[] = [];

beforeEach(() => {
  available = true;
  decrypts = true;
  controllers = [];
  userData = mkdtempSync(join(tmpdir(), "local-workspace-"));
});
afterEach(async () => {
  for (const controller of controllers) await controller.stop();
  rmSync(userData, { recursive: true, force: true });
});
afterAll(() => {
  Object.defineProperty(process, "platform", { value: real.platform });
  Object.defineProperty(process, "arch", { value: real.arch });
  if (real.shell === undefined) delete process.env.SHELL;
  else process.env.SHELL = real.shell;
});

const vaultPath = () => join(userData, "device-vault.json");
const configPath = () => join(userData, "local-workspace.json");
const layout = () => localLayout(userData, "default");

function setup() {
  const runtime = fakeLocalRuntime(join(userData, "resources"));
  const errors: string[] = [];
  const answers = { signIn: 200, signIns: 0 };
  const controller = new LocalWorkspaceController({
    userData,
    vault: new SecretVault(vaultPath()),
    appVersion: "14.21.0",
    packaged: true,
    resourcesPath: join(userData, "resources"),
    repo: userData,
    deviceLabel: () => "Mac",
    memory: () => ({ profile: "light" }) as never,
    sessionFor: () =>
      ({
        fetch: async (_url: string, init: RequestInit) => {
          if (init.method !== "POST") return Response.json({ servers: [] });
          answers.signIns += 1;
          return Response.json(
            { installation_id: "installation", cockpit_path: "/cockpit" },
            { status: answers.signIn },
          );
        },
      }) as never,
    window: () => null,
    onChange: () => {},
    onSignedIn: () => {},
    onGone: () => {},
    onSecret: () => {},
    onError: (scope, error) => errors.push(`${scope}: ${String(error)}`),
    onStartFailed: () => {},
  });
  controllers.push(controller);
  return { runtime, controller, errors, answers };
}

function existingData() {
  mkdirSync(layout().pgdata, { recursive: true });
  writeFileSync(join(layout().pgdata, "PG_VERSION"), "18");
}

function configured() {
  writeFileSync(configPath(), JSON.stringify({ deviceId: "device", configured: true }));
}

function sealedVault() {
  const vault = new SecretVault(vaultPath());
  vault.set("local-engine:database-password", "password");
  vault.set("local-engine:master-key", "f".repeat(64));
}

describe("secrets of the local workspace", () => {
  test("a first start creates them once and a second start reuses them", async () => {
    const first = setup();
    await first.controller.begin();
    const stored = readFileSync(vaultPath(), "utf8");
    await first.controller.stop();
    const second = setup();
    await second.controller.begin();
    expect(readFileSync(vaultPath(), "utf8")).toBe(stored);
  }, 30_000);

  test.each([
    ["missing", () => {}, "secrets"],
    ["corrupt", () => writeFileSync(vaultPath(), '{"schema":'), "secrets"],
    ["unreadable", () => mkdirSync(vaultPath()), "unreadable"],
    [
      "without keychain",
      () => {
        sealedVault();
        available = false;
      },
      "keychain",
    ],
    [
      "not decryptable",
      () => {
        sealedVault();
        decrypts = false;
      },
      "keychain",
    ],
  ] as const)(
    "with existing data and a vault that is %s nothing is replaced",
    async (_name, prepare, kind) => {
      existingData();
      prepare();
      const content = () =>
        existsSync(vaultPath()) && _name !== "unreadable"
          ? readFileSync(vaultPath(), "utf8")
          : null;
      const before = content();
      const { controller, runtime } = setup();
      await expect(controller.begin() as Promise<unknown>).rejects.toThrow();
      expect(controller.view(true).error).toBe(kind);
      expect(content()).toBe(before);
      expect(readdirSync(userData).filter((name) => name.includes(".kept-"))).toEqual([]);
      expect(runtime.calls()).toEqual([]);
    },
  );

  test("without existing data a secret the keychain cannot open is replaced", async () => {
    sealedVault();
    writeFileSync(
      vaultPath(),
      readFileSync(vaultPath(), "utf8").replaceAll(/"sealed": "[^"]+"/g, '"sealed": "bG9zdA=="'),
    );
    const { controller } = setup();
    await controller.begin();
    expect(controller.view(true).error).toBeNull();
    expect(readdirSync(userData).some((name) => name.includes(".kept-"))).toBe(true);
  }, 30_000);

  test("once the keychain is back the same retry opens the data", async () => {
    existingData();
    sealedVault();
    available = false;
    const { controller } = setup();
    await expect(controller.begin() as Promise<unknown>).rejects.toThrow();
    available = true;
    await controller.begin();
    expect(controller.view(true).error).toBeNull();
  }, 30_000);
});

describe("workspace settings that cannot be read", () => {
  test("nothing starts in the default folder, and a retry reads them again", async () => {
    mkdirSync(configPath());
    const { controller, runtime } = setup();
    await expect(controller.begin() as Promise<unknown>).rejects.toThrow("local_file_unreadable");
    expect(controller.view(true).error).toBe("unreadable");
    expect(runtime.calls()).toEqual([]);
    rmSync(configPath(), { recursive: true });
    configured();
    await controller.begin();
    expect(controller.view(true).configured).toBe(true);
    expect(controller.ready).toBe(true);
  }, 30_000);
});

describe("trying again after a failure", () => {
  test("a restart that fails after a crash can be started again", async () => {
    configured();
    const { controller, runtime } = setup();
    await controller.begin();
    expect(controller.ready).toBe(true);
    runtime.fail("engine");
    process.kill(runtime.pid("engine"), "SIGKILL");
    await until(() => controller.view(true).error !== null);
    expect(controller.view(true)).toMatchObject({ attention: true, working: false });
    runtime.repair("engine");
    await controller.begin();
    expect(controller.view(true)).toMatchObject({ attention: false, error: null, working: false });
  }, 30_000);

  test("a setup whose first sign-in failed is finished by the next try", async () => {
    const { controller, runtime, answers } = setup();
    answers.signIn = 500;
    await controller.finish({ name: "Anna", ai: null });
    expect(controller.view(true)).toMatchObject({ error: "failed", configured: false });
    answers.signIn = 200;
    await controller.finish({ name: "Anna", ai: null });
    expect(controller.view(true)).toMatchObject({ error: null, configured: true });
    expect(controller.ready).toBe(true);
    expect(runtime.calls().filter((name) => name === "engine")).toHaveLength(1);
  }, 30_000);

  test("a crash that recovers signs in again without a retry", async () => {
    configured();
    const { controller, runtime, answers } = setup();
    await controller.begin();
    process.kill(runtime.pid("engine"), "SIGKILL");
    await until(() => !controller.ready);
    await until(() => controller.ready && answers.signIns === 2);
    expect(controller.view(true).error).toBeNull();
  }, 30_000);

  test("a failed sign-in after the start is retried on the running engine", async () => {
    configured();
    const { controller, runtime, answers } = setup();
    answers.signIn = 500;
    await expect(controller.begin() as Promise<unknown>).rejects.toThrow("local sign-in");
    expect(controller.view(true).attention).toBe(true);
    answers.signIn = 200;
    await controller.begin();
    expect(controller.ready).toBe(true);
    expect(runtime.calls().filter((name) => name === "engine")).toHaveLength(1);
  }, 30_000);
});
