import { afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "upgrade-postgres-18-to-19.sh");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "subkit-pg19-upgrade-"));
  roots.push(root);
  const bin = join(root, "bin");
  const calls = join(root, "docker-calls");
  mkdirSync(bin);
  writeFileSync(join(root, "docker-compose.yml"), "services: {}\n");
  writeFileSync(calls, "");
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(calls)}\nexit 99\n`,
    { mode: 0o755 },
  );
  return { root, calls };
}

function run(root: string, backup: string, extraEnv: Record<string, string> = {}) {
  return Bun.spawnSync(["bash", SCRIPT, backup], {
    cwd: root,
    env: {
      ...process.env,
      COMPOSE_FILE: "",
      COMPOSE_PROJECT_NAME: "",
      DOCKER_CONTEXT: "",
      PATH: `${join(root, "bin")}:${process.env.PATH}`,
      ...extraEnv,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
}

function stderr(result: ReturnType<typeof run>) {
  return new TextDecoder().decode(result.stderr);
}

describe("upgrade-postgres-18-to-19.sh preflight", () => {
  test.each(["docker-compose.override.yml", "compose.override.yaml"])(
    "keeps an existing operator override unchanged: %s",
    (override) => {
      const { root, calls } = fixture();
      const backup = join(root, "backup");
      const sentinel = "operator configuration must survive";
      writeFileSync(join(root, override), sentinel);

      const result = run(root, backup);

      expect(result.exitCode).not.toBe(0);
      expect(stderr(result)).toContain(`${override} already exists`);
      expect(readFileSync(join(root, override), "utf8")).toBe(sentinel);
      expect(existsSync(backup)).toBe(false);
      expect(readFileSync(calls, "utf8")).toBe("");
    },
  );

  test("refuses a symlinked operator override without following or replacing it", () => {
    const { root, calls } = fixture();
    const backup = join(root, "backup");
    const target = join(root, "operator-override.yml");
    const override = join(root, "docker-compose.override.yml");
    writeFileSync(target, "operator sentinel\n");
    symlinkSync(target, override);

    const result = run(root, backup);

    expect(result.exitCode).not.toBe(0);
    expect(stderr(result)).toContain("docker-compose.override.yml already exists");
    expect(lstatSync(override).isSymbolicLink()).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("operator sentinel\n");
    expect(existsSync(backup)).toBe(false);
    expect(readFileSync(calls, "utf8")).toBe("");
  });

  test("refuses an existing backup directory before Docker can mutate anything", () => {
    const { root, calls } = fixture();
    const backup = join(root, "backup");
    mkdirSync(backup);
    writeFileSync(join(backup, "sentinel"), "keep");

    const result = run(root, backup);

    expect(result.exitCode).not.toBe(0);
    expect(stderr(result)).toContain("backup directory already exists");
    expect(readFileSync(join(backup, "sentinel"), "utf8")).toBe("keep");
    expect(readFileSync(calls, "utf8")).toBe("");
  });

  test("refuses a caller-selected Compose project before Docker can mutate anything", () => {
    const { root, calls } = fixture();
    const backup = join(root, "backup");

    const result = run(root, backup, { COMPOSE_PROJECT_NAME: "other-installation" });

    expect(result.exitCode).not.toBe(0);
    expect(stderr(result)).toContain("COMPOSE_PROJECT_NAME is set");
    expect(existsSync(backup)).toBe(false);
    expect(readFileSync(calls, "utf8")).toBe("");
  });

  test("refuses a PostgreSQL container from a different Compose working directory", () => {
    const { root, calls } = fixture();
    const backup = join(root, "backup");
    writeFileSync(
      join(root, "bin", "docker"),
      [
        "#!/bin/sh",
        `printf '%s\\n' "$*" >> ${JSON.stringify(calls)}`,
        'if [ "$1" = compose ]; then printf "pg18\\n"; exit 0; fi',
        'case "$3" in',
        '  *State.Running*) printf "true\\n" ;;',
        '  *project.working_dir*) printf "/other-installation\\n" ;;',
        "  *) exit 98 ;;",
        "esac",
      ].join("\n"),
    );

    const result = run(root, backup);

    expect(result.exitCode).not.toBe(0);
    expect(stderr(result)).toContain("belongs to a different Compose working directory");
    const dockerCalls = readFileSync(calls, "utf8");
    expect(dockerCalls).toContain("compose ps -aq postgres");
    expect(dockerCalls).toContain("inspect --format");
    expect(dockerCalls).not.toMatch(/\b(stop|pull|up)\b/);
  });

  test("refuses a second run while its upgrade lock exists", () => {
    const { root, calls } = fixture();
    const backup = join(root, "backup");
    const lock = join(root, ".subkit-pg19-upgrade.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner"), "first helper still running");

    const result = run(root, backup);

    expect(result.exitCode).not.toBe(0);
    expect(stderr(result)).toContain("another upgrade lock exists");
    expect(readFileSync(join(lock, "owner"), "utf8")).toBe("first helper still running");
    expect(existsSync(backup)).toBe(false);
    expect(readFileSync(calls, "utf8")).toBe("");
  });
});
