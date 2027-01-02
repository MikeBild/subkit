import { afterEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const posted: { type: string; sites?: unknown }[] = [];
const holdExit: { release: (() => void) | null } = { release: null };

mock.module("electron", () => ({
  shell: {},
  utilityProcess: {
    fork: () => {
      const exits: ((code: number) => void)[] = [];
      return {
        on() {},
        once: (_name: string, listener: (code: number) => void) => exits.push(listener),
        postMessage: (message: { type: string }) => {
          posted.push(message);
          if (message.type !== "shutdown") return;
          const exit = () => {
            for (const listener of exits.splice(0)) listener(0);
          };
          if (holdExit.release) holdExit.release = exit;
          else exit();
        },
      };
    },
  },
}));

const real = process.platform;
const realArch = process.arch;
Object.defineProperty(process, "platform", { value: "darwin" });
Object.defineProperty(process, "arch", { value: "arm64" });
const { RunnerWiring } = await import("./runner-wiring.ts");
Object.defineProperty(process, "platform", { value: real });
Object.defineProperty(process, "arch", { value: realArch });

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function settle() {
  for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
}

async function enroll(
  state: {
    unreadable?: boolean;
    unknown?: boolean;
    opens: () => boolean;
    browser?: () => unknown;
  },
  act: (wiring: InstanceType<typeof RunnerWiring>) => Promise<void> = async () => {},
) {
  const userData = mkdtempSync(join(tmpdir(), "runner-wiring-"));
  dirs.push(userData);
  const stored: string[] = [];
  const errors: string[] = [];
  let enrollments = 0;
  const wiring = new RunnerWiring({
    userData,
    script: "runner.js",
    version: "14.21.0",
    locale: () => "en",
    vault: {
      opens: state.opens,
      available: () => true,
      set: (name: string) => stored.push(name),
      list: () => [],
    },
    allowances: {
      unreadable: state.unreadable ?? false,
      runnerIdFor: () => (state.unreadable || state.unknown ? null : "known"),
      rememberRunner: () => {},
    },
    computer: () => ({ enabled: false, apps: [], helper: null }),
    browser: state.browser ?? (() => null),
    permissions: () => ({}),
    target: () => ({
      origin: "https://test.invalid",
      profileId: "p",
      installationId: null,
      localWorkspaceOrigin: null,
      api: {
        send: async () => {
          enrollments += 1;
          return {
            status: 201,
            json: {
              device_runner_id: "0b9f7f0e-6a55-4c0f-9a5e-0d4f3b1c2a10",
              device_label: "Mac",
            },
          };
        },
      },
    }),
    onEnrolled: () => {},
    onExit: () => {},
    onState: () => {},
    onError: (scope: string) => errors.push(scope),
  } as never);
  wiring.refresh();
  await settle();
  await act(wiring);
  await wiring.shutdown();
  return { stored, errors, enrollments };
}

describe("the runner key", () => {
  test("is not replaced while the allowances cannot be read", async () => {
    expect(await enroll({ unreadable: true, opens: () => false })).toMatchObject({
      stored: [],
      enrollments: 0,
    });
  });

  test("is not replaced while the vault or the keychain is unavailable", async () => {
    const opens = () => {
      throw new Error("local_keychain_unavailable");
    };
    for (const unknown of [false, true])
      expect(await enroll({ opens, unknown })).toEqual({
        stored: [],
        errors: ["runner.wiring"],
        enrollments: 0,
      });
  });

  test("is replaced once the keychain can no longer open it", async () => {
    expect(await enroll({ opens: () => false })).toMatchObject({
      stored: ["runner-key:https://test.invalid"],
      enrollments: 1,
    });
  });
});

describe("the websites of a runner", () => {
  test("a website allowed while the runner restarts reaches the new runner", async () => {
    let browser: { sites: string[] } | null = null;
    await enroll({ opens: () => true, browser: () => browser }, async (wiring) => {
      holdExit.release = () => {};
      browser = { sites: [] };
      wiring.refresh();
      await settle();
      browser = { sites: ["https://shop.test"] };
      wiring.refresh();
      const release = holdExit.release;
      holdExit.release = null;
      release?.();
      await settle();
    });
    expect(posted.findLast((message) => message.type === "sites")?.sites).toEqual([
      "https://shop.test",
    ]);
  });
});
