import { describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Listener = (value: unknown) => void;

class FakeChild {
  private readonly listeners = new Map<string, Listener[]>();
  readonly sent: unknown[] = [];
  on(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
    return this;
  }
  once(name: string, listener: Listener) {
    return this.on(name, listener);
  }
  postMessage(message: unknown) {
    this.sent.push(message);
    if ((message as { type?: string }).type === "shutdown") this.emit("exit", 0);
  }
  kill() {
    this.emit("exit", 1);
  }
  emit(name: string, value: unknown) {
    for (const listener of this.listeners.get(name) ?? []) listener(value);
  }
}

const children: FakeChild[] = [];

mock.module("electron", () => ({
  shell: { trashItem: async () => {} },
  utilityProcess: {
    fork: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
  },
}));

const { createRunnerHost } = await import("./runner-host.ts");
const { KeepAwake } = await import("./keep-awake.ts");

function host(
  awake: InstanceType<typeof KeepAwake>,
  onAskApp?: (app: { bundle_id: string; name: string | null }) => Promise<boolean>,
  overrides: Partial<Parameters<typeof createRunnerHost>[0]> = {},
) {
  return createRunnerHost({
    ...(onAskApp ? { onAskApp } : {}),
    script: "runner.js",
    config: {} as never,
    computer: () => ({}) as never,
    permissions: () => ({}) as never,
    onLive: () => {},
    onTakeoverFrame: () => {},
    onBusy: (command_id, busy) =>
      awake.apply({ type: busy ? "step_started" : "step_ended", command_id }),
    onExit: () => awake.apply({ type: "runner_ended" }),
    onProblem: () => {},
    idleSeconds: () => null,
    stopStatePath: join(mkdtempSync(join(tmpdir(), "runner-host-")), "stop.json"),
    files: () => ({}) as never,
    mayTouch: () => false,
    mark: async () => false,
    volumeId: async () => null,
    privateKey: () => null,
    onState: () => {},
    now: () => 0,
    ...overrides,
  });
}

function fakePower() {
  const active = new Set<number>();
  let next = 1;
  return {
    active,
    start: () => {
      active.add(next);
      return next++;
    },
    stop: (id: number) => {
      active.delete(id);
    },
  };
}

describe("runner host releases the awake hold whenever the runner goes away", () => {
  test("a shutdown in the middle of a step releases it", async () => {
    const power = fakePower();
    const awake = new KeepAwake(power);
    const runner = host(awake);
    runner.start();
    children.at(-1)?.emit("message", { type: "busy", command_id: "c1", busy: true });
    expect(power.active.size).toBe(1);
    await runner.shutdown();
    expect(power.active.size).toBe(0);
  });

  test("a crash in the middle of a step releases it", () => {
    const power = fakePower();
    const awake = new KeepAwake(power);
    const runner = host(awake);
    runner.start();
    const child = children.at(-1);
    child?.emit("message", { type: "busy", command_id: "c2", busy: true });
    expect(power.active.size).toBe(1);
    child?.kill();
    expect(power.active.size).toBe(0);
    void runner.shutdown();
  });
});

describe("runner host and the allowance asks", () => {
  test("a new site reaches the running runner without a restart", async () => {
    const runner = host(new KeepAwake(fakePower()));
    runner.start();
    const child = children.at(-1);
    const before = children.length;
    const site = {
      kind: "site" as const,
      origin: "https://shop.example",
      entered_by: "person" as const,
    };
    runner.sitesChanged([site] as never);
    expect(child?.sent).toContainEqual({ type: "sites", sites: [site] });
    expect(children.length).toBe(before);
    await runner.shutdown();
  });

  test("a starting or restarted runner gets the current sites, not those of its creation", () => {
    const site = (origin: string) => [{ kind: "site", origin }] as never;
    const runner = host(new KeepAwake(fakePower()), undefined, {
      config: { browser: { cli_path: "cli", sites: site("https://old.test") } } as never,
    });
    runner.start();
    const child = children.at(-1) as FakeChild;
    runner.sitesChanged(site("https://new.test"));
    child.emit("message", { type: "ready" });
    expect(child.sent.at(-1)).toMatchObject({
      type: "start",
      config: { browser: { cli_path: "cli", sites: site("https://new.test") } },
    });
  });

  test("the runner's ask for an app reaches the app and the answer goes back", async () => {
    const asked: { bundle_id: string; name: string | null }[] = [];
    const runner = host(new KeepAwake(fakePower()), async (app) => {
      asked.push(app);
      return true;
    });
    runner.start();
    const child = children.at(-1);
    child?.emit("message", {
      type: "ask_app",
      request_id: "r1",
      bundle_id: "com.example.Shop",
      name: "Shop",
    });
    await new Promise((next) => setImmediate(next));
    expect(child?.sent).toContainEqual({ type: "app_answer", request_id: "r1", ok: true });
    expect(asked).toEqual([{ bundle_id: "com.example.Shop", name: "Shop" }]);
    await runner.shutdown();
  });
});

describe("runner host with local data that cannot be read", () => {
  test("Stop still reaches the runner when the stop state cannot be saved", async () => {
    const stopStatePath = join(mkdtempSync(join(tmpdir(), "runner-host-")), "stop.json");
    mkdirSync(stopStatePath);
    const runner = host(new KeepAwake(fakePower()), undefined, { stopStatePath });
    runner.start();
    const child = children.at(-1);
    runner.stop();
    expect(child?.sent).toContainEqual(expect.objectContaining({ type: "stop" }));
    await runner.shutdown();
  });

  test("a vault error answers the signature request instead of leaving it open", async () => {
    const runner = host(new KeepAwake(fakePower()), undefined, {
      privateKey: () => {
        throw new Error("local_keychain_unavailable");
      },
    });
    runner.start();
    const child = children.at(-1);
    child?.emit("message", { type: "sign_assertion", request_id: "s1", assertion: "a.b" });
    await new Promise((next) => setImmediate(next));
    expect(child?.sent).toContainEqual({ type: "signed", request_id: "s1", signature: null });
    await runner.shutdown();
  });
});
