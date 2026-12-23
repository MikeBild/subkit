import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { configDir, configPath } from "../config.ts";

const SRC = resolve(import.meta.dir, "..");

const WORKER = `
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCommand } from ${JSON.stringify(Bun.resolveSync("citty", SRC))};
import { profileCommand } from ${JSON.stringify(join(SRC, "commands/profile.ts"))};
import { loadConfig, resolveProfile } from ${JSON.stringify(join(SRC, "config.ts"))};

const [me, other, url, barrier] = process.argv.slice(-4);
const quiet = process.stdout.write.bind(process.stdout);
process.stdout.write = (() => true) as typeof process.stdout.write;
await runCommand(profileCommand, {
  rawArgs: ["add", "--name", "journey", "--engine-url", url, "--api-key", "wf_live_" + me],
});
await runCommand(profileCommand, { rawArgs: ["use", "journey"] });
writeFileSync(join(barrier, me), "ready");
const until = Date.now() + 20_000;
while (!existsSync(join(barrier, other)) && Date.now() < until) await Bun.sleep(10);
const profile = resolveProfile();
quiet(JSON.stringify({ engine_url: profile.engine_url, active: loadConfig().active_profile }) + "\\n");
`;

describe("SUBKIT_HOME isolates the CLI config", () => {
  let saved: string | undefined;
  let root: string;

  beforeEach(() => {
    saved = process.env.SUBKIT_HOME;
    root = mkdtempSync(join(tmpdir(), "subkit-home-"));
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.SUBKIT_HOME;
    else process.env.SUBKIT_HOME = saved;
    rmSync(root, { recursive: true, force: true });
  });

  test("configDir() uses SUBKIT_HOME when it is set and ~/.subkit otherwise", () => {
    process.env.SUBKIT_HOME = join(root, "own");
    expect(configDir()).toBe(join(root, "own"));
    expect(configPath()).toBe(join(root, "own", "config.json"));
    process.env.SUBKIT_HOME = "";
    expect(configDir()).toBe(join(homedir(), ".subkit"));
    delete process.env.SUBKIT_HOME;
    expect(configDir()).toBe(join(homedir(), ".subkit"));
  });

  test("two concurrent CLI runs that share HOME keep their own 'journey' profile", async () => {
    const home = join(root, "shared-home");
    const barrier = join(root, "barrier");
    for (const dir of [home, barrier]) Bun.spawnSync(["mkdir", "-p", dir]);
    const script = join(root, "worker.ts");
    await Bun.write(script, WORKER);
    const env: Record<string, string | undefined> = { ...process.env };
    for (const key of ["SUBKIT_ENGINE_URL", "SUBKIT_API_KEY", "SUBKIT_TENANT", "SUBKIT_PROFILE"]) {
      delete env[key];
    }
    const run = (me: string, other: string, url: string) =>
      Bun.spawn([process.execPath, "--no-env-file", script, me, other, url, barrier], {
        cwd: SRC,
        env: { ...env, HOME: home, XDG_CONFIG_HOME: home, SUBKIT_HOME: join(root, me) },
        stdout: "pipe",
        stderr: "pipe",
      });
    const workers = [
      { me: "a", url: "http://127.0.0.1:41001", proc: run("a", "b", "http://127.0.0.1:41001") },
      { me: "b", url: "http://127.0.0.1:41002", proc: run("b", "a", "http://127.0.0.1:41002") },
    ];
    const results = await Promise.all(
      workers.map(async (w) => {
        const [out, err, code] = await Promise.all([
          new Response(w.proc.stdout).text(),
          new Response(w.proc.stderr).text(),
          w.proc.exited,
        ]);
        if (code !== 0) throw new Error(`worker ${w.me} exited ${code}: ${err}`);
        return { ...w, seen: JSON.parse(out.trim().split("\n").pop() ?? "{}") };
      }),
    );
    for (const r of results) {
      expect({ worker: r.me, ...r.seen }).toEqual({
        worker: r.me,
        engine_url: r.url,
        active: "journey",
      });
      expect(existsSync(join(root, r.me, "config.json"))).toBe(true);
    }
    expect(existsSync(join(home, ".subkit", "config.json"))).toBe(false);
  }, 60_000);
});
