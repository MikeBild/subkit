import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { SQL } from "bun";
import { targetFor } from "../shared/local/postgres-bundle.ts";
import { localLayout } from "../shared/local/supervisor-model.ts";
import { LocalEngine } from "./local-engine.ts";
import { fakeLocalRuntime, until } from "./local-runtime.fixture.ts";

const target = targetFor(process.platform, process.arch);
const postgresDir = resolve(import.meta.dir, `../../resources/postgres/${target}`);
const bundled = target !== null && existsSync(join(postgresDir, ".bundle.json"));
const PASSWORD = "local-engine-test-password";

let workspace: string | null = null;

afterAll(async () => {
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

function query(engine: LocalEngine): SQL {
  const endpoint = engine.databaseEndpointInUse();
  if (endpoint?.kind !== "socket") throw new Error("expected a socket endpoint");
  return new SQL({
    path: join(endpoint.directory, ".s.PGSQL.5432"),
    username: "subkit",
    password: PASSWORD,
    database: "postgres",
    max: 1,
  });
}

describe.skipIf(!bundled || target?.startsWith("win32"))("bundled PostgreSQL", () => {
  test("initializes, starts on its socket, backs up, restores and stops", async () => {
    workspace = await mkdtemp(join(tmpdir(), "subkit-local-"));
    const layout = localLayout(workspace, "default");
    const statuses: string[] = [];
    const engine = new LocalEngine({
      postgresDir,
      target: target ?? "darwin-arm64",
      engineCommand: [],
      appVersion: "11.3.0",
      layout,
      databasePassword: PASSWORD,
      masterKey: "0".repeat(64),
      preferredPort: null,
      onStatus: (state) => statuses.push(state.phase),
    });
    await engine.prepare();
    const started = performance.now();
    expect(await engine.initCluster()).toBe(true);
    expect(await engine.initCluster()).toBe(false);
    await engine.startDatabase();
    const coldStartMs = performance.now() - started;
    expect(coldStartMs).toBeLessThan(10_000);

    const sql = query(engine);
    const [settings] = await sql`select current_setting('shared_buffers') as buffers,
        current_setting('max_connections') as connections, current_setting('jit') as jit`;
    expect(settings).toEqual({ buffers: "64MB", connections: "50", jit: "off" });
    await sql`create extension if not exists pgcrypto`;
    const [crypto] = await sql`select encode(digest('a', 'sha256'), 'hex') as hash`;
    expect(crypto.hash).toBe("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");
    await sql`create table notes (body text, tsv tsvector generated always as
        (to_tsvector('english'::regconfig, body)) stored)`;
    await sql`insert into notes (body) values ('Invoices were running late')`;
    const [match] = await sql`select count(*)::int as hits from notes
        where tsv @@ plainto_tsquery('english', 'invoice run')`;
    expect(match.hits).toBe(1);

    const name = await engine.backup("manual");
    expect(await engine.listBackups()).toEqual([name]);
    await sql`delete from notes`;
    await sql`insert into notes (body) values ('changed after the backup')`;
    await sql.close();
    expect(await engine.restore(name)).toBeNull();
    expect(
      (await engine.listBackups()).filter((backup) => backup.endsWith("-restore")),
    ).toHaveLength(1);
    const after = query(engine);
    const rows = await after`select body from notes`;
    expect(rows.map((row: { body: string }) => row.body)).toEqual(["Invoices were running late"]);
    await after.close();

    await engine.stop();
    expect(existsSync(join(layout.pgdata, "postmaster.pid"))).toBe(false);
    expect(statuses.at(-1)).toBe("stopped");
  }, 60_000);
});

describe("engine start failure", () => {
  test("the rejection carries the boot.failed phase and cause the engine printed last", async () => {
    const root = await mkdtemp(join(tmpdir(), "subkit-boot-failed-"));
    try {
      const layout = localLayout(root, "default");
      await mkdir(layout.logs, { recursive: true });
      const line = JSON.stringify({
        level: "fatal",
        action: "boot.failed",
        phase: "listen",
        error: "listen EADDRINUSE: address already in use 127.0.0.1:47811",
      });
      const engine = new LocalEngine({
        postgresDir: root,
        target: "darwin-arm64",
        engineCommand: [
          process.execPath,
          "-e",
          `console.log(${JSON.stringify(line)}); process.exit(1)`,
        ],
        appVersion: "12.1.2",
        layout,
        databasePassword: PASSWORD,
        masterKey: "a".repeat(64),
        preferredPort: null,
        readyTimeoutMs: 20_000,
        resolvePath: async () => process.env.PATH ?? "",
      });
      Object.assign(engine, { endpoint: { kind: "tcp", host: "127.0.0.1", port: 5432 } });
      await expect(engine.startEngine()).rejects.toThrow(
        "the engine ended while starting (exit 1) in listen: listen EADDRINUSE: address already in use 127.0.0.1:47811; see engine.log",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("engine environment", () => {
  test("passes the login-shell PATH, Docker settings and system CAs but no other host variables", async () => {
    const root = await mkdtemp(join(tmpdir(), "subkit-engine-env-"));
    const saved = {
      DOCKER_HOST: process.env.DOCKER_HOST,
      SUBKIT_UNRELATED: process.env.SUBKIT_UNRELATED,
    };
    process.env.DOCKER_HOST = "unix:///tmp/docker-test.sock";
    process.env.SUBKIT_UNRELATED = "leak";
    try {
      const layout = localLayout(root, "default");
      await mkdir(layout.logs, { recursive: true });
      const dump = join(root, "env.json");
      const engine = new LocalEngine({
        postgresDir: root,
        target: "darwin-arm64",
        engineCommand: [
          process.execPath,
          "-e",
          `require("node:fs").writeFileSync(${JSON.stringify(dump)}, JSON.stringify(process.env)); process.exit(1)`,
        ],
        appVersion: "13.3.0",
        layout,
        databasePassword: PASSWORD,
        masterKey: "a".repeat(64),
        preferredPort: null,
        readyTimeoutMs: 20_000,
        resolvePath: async () => `/opt/homebrew/bin:${process.env.PATH ?? ""}`,
      });
      Object.assign(engine, { endpoint: { kind: "tcp", host: "127.0.0.1", port: 5432 } });
      await expect(engine.startEngine()).rejects.toThrow("the engine ended while starting");
      const env = JSON.parse(await readFile(dump, "utf8")) as Record<string, string>;
      expect(env.PATH?.startsWith("/opt/homebrew/bin:")).toBe(true);
      expect(env.DOCKER_HOST).toBe("unix:///tmp/docker-test.sock");
      expect(env.NODE_USE_SYSTEM_CA).toBe("1");
      expect(env.SUBKIT_DEPLOYMENT_MODE).toBe("local_workspace");
      expect(env.SUBKIT_UNRELATED).toBeUndefined();
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("memory profile wiring", () => {
  async function startWith(memoryProfile: "light" | "standard" | undefined) {
    const root = await mkdtemp(join(tmpdir(), "subkit-memory-profile-"));
    const layout = localLayout(root, "default");
    await mkdir(layout.logs, { recursive: true });
    await mkdir(join(root, "bin"), { recursive: true });
    const argsDump = join(root, "postgres-args.json");
    const envDump = join(root, "engine-env.json");
    const postgres = join(root, "bin", "postgres");
    await writeFile(
      postgres,
      `#!${process.execPath}\nrequire("node:fs").writeFileSync(${JSON.stringify(argsDump)}, JSON.stringify(process.argv.slice(2))); process.exit(1)\n`,
    );
    await chmod(postgres, 0o755);
    const engine = new LocalEngine({
      postgresDir: root,
      target: "darwin-arm64",
      engineCommand: [
        process.execPath,
        "-e",
        `require("node:fs").writeFileSync(${JSON.stringify(envDump)}, JSON.stringify(process.env)); process.exit(1)`,
      ],
      appVersion: "14.11.0",
      layout,
      databasePassword: PASSWORD,
      masterKey: "a".repeat(64),
      preferredPort: null,
      readyTimeoutMs: 20_000,
      resolvePath: async () => process.env.PATH ?? "",
      ...(memoryProfile ? { memoryProfile } : {}),
    });
    try {
      await expect(engine.startDatabase()).rejects.toThrow("PostgreSQL ended while starting");
      Object.assign(engine, { endpoint: { kind: "tcp", host: "127.0.0.1", port: 5432 } });
      await expect(engine.startEngine()).rejects.toThrow("the engine ended while starting");
      return {
        postgresArgs: JSON.parse(await readFile(argsDump, "utf8")) as string[],
        engineEnv: JSON.parse(await readFile(envDump, "utf8")) as Record<string, string>,
      };
    } finally {
      await engine.stop().catch(() => undefined);
      await rm(root, { recursive: true, force: true });
    }
  }

  test("the light profile starts PostgreSQL and the engine with smaller limits", async () => {
    const { postgresArgs, engineEnv } = await startWith("light");
    expect(postgresArgs).toContain("max_connections=25");
    expect(postgresArgs).toContain("shared_buffers=32MB");
    expect(postgresArgs).toContain("max_worker_processes=2");
    expect(engineEnv.SUBKIT_DEVICE_PROFILE).toBe("light");
  });

  test("without a light profile PostgreSQL and the engine keep the standard limits", async () => {
    const { postgresArgs, engineEnv } = await startWith(undefined);
    expect(postgresArgs).toContain("max_connections=50");
    expect(postgresArgs).toContain("shared_buffers=64MB");
    expect(engineEnv.SUBKIT_DEVICE_PROFILE).toBe("standard");
  });
});

describe.skipIf(process.platform === "win32")("start with existing data", () => {
  const roots: string[] = [];
  const engines: LocalEngine[] = [];
  afterEach(async () => {
    for (const engine of engines.splice(0)) await engine.stop();
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });

  async function setup(state: string | null) {
    const root = await mkdtemp(join(tmpdir(), "subkit-existing-"));
    roots.push(root);
    const runtime = fakeLocalRuntime(join(root, "resources"));
    const layout = localLayout(root, "default");
    await mkdir(layout.pgdata, { recursive: true });
    await writeFile(join(layout.pgdata, "PG_VERSION"), "18");
    if (state !== null) await writeFile(layout.state, state);
    const statuses: string[] = [];
    const engine = new LocalEngine({
      postgresDir: runtime.postgresDir,
      target: "darwin-arm64",
      engineCommand: [runtime.engine],
      appVersion: "14.21.0",
      layout,
      databasePassword: PASSWORD,
      masterKey: "a".repeat(64),
      preferredPort: null,
      resolvePath: async () => process.env.PATH ?? "",
      onStatus: (status) => statuses.push(status.phase),
    });
    engines.push(engine);
    return { runtime, layout, engine, statuses };
  }

  test.each([
    ["missing", null],
    ["corrupt", '{"engine_version":"14.2'],
    ["not a version", '{"engine_version":"unknown","port":null}'],
  ])(
    "a %s engine version is backed up before the engine migrates",
    async (_name, state) => {
      const { runtime, layout, engine } = await setup(state);
      await engine.start();
      expect(runtime.calls()).toEqual(["postgres", "pg_dump", "engine"]);
      expect(await engine.listBackups()).toHaveLength(1);
      expect(JSON.parse(await readFile(layout.state, "utf8")).engine_version).toBe("14.21.0");
      await engine.stop();
      await engine.start();
      expect(await engine.listBackups()).toHaveLength(1);
    },
    30_000,
  );

  test("an unreadable engine state is backed up, stays untouched and does not stop the start", async () => {
    const { runtime, layout, engine } = await setup(null);
    await mkdir(layout.state);
    await engine.start();
    expect(runtime.calls()).toEqual(["postgres", "pg_dump", "engine"]);
    expect((await stat(layout.state)).isDirectory()).toBe(true);
  }, 30_000);

  test("trying a failed upgrade again keeps the backup from before the first try", async () => {
    const { runtime, engine, layout } = await setup('{"engine_version":"14.20.0","port":null}');
    runtime.fail("engine");
    const kept: string[][] = [];
    for (let round = 0; round < 5; round++) {
      await expect(engine.start()).rejects.toThrow();
      kept.push((await readdir(layout.backups)).sort());
      await Bun.sleep(1_050);
    }
    expect(kept.at(-1)?.[0]).toBe(kept[0]?.[0] ?? "");
    expect(kept.at(-1)).toHaveLength(4);
  }, 60_000);

  test("a failed backup never reaches the engine", async () => {
    const { runtime, engine } = await setup(null);
    runtime.fail("pg_dump");
    await expect(engine.start()).rejects.toThrow("pg_dump failed");
    expect(runtime.calls()).toEqual(["postgres", "pg_dump"]);
    expect(engine.status.phase).toBe("failed");
  }, 30_000);

  test("failed is reported only once both processes are gone, and a new start works", async () => {
    const { runtime, engine, statuses } = await setup('{"engine_version":"14.21.0","port":null}');
    await engine.start();
    // allow-wall-clock: the crash window is measured from the real clock
    Object.assign(engine, { crashes: Array(5).fill(Date.now()) });
    process.kill(runtime.pid("engine"), "SIGKILL");
    await until(() => statuses.at(-1) === "failed");
    expect(() => process.kill(runtime.pid("postgres"), 0)).toThrow();
    expect(engine.currentSession()).toBeNull();
    await engine.start();
    expect(engine.status.phase).toBe("running");
  }, 30_000);
});
