import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");

describe("typecheck slots", () => {
  test("the slot lock lives in one fixed directory, not under the per-sandbox TMPDIR", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "typecheck-sandbox-"));
    const locks = mkdtempSync(join(tmpdir(), "typecheck-locks-"));
    try {
      const run = Bun.spawnSync(["bash", "scripts/typecheck.sh", "ls", locks], {
        cwd: ROOT,
        env: { ...process.env, TMPDIR: sandbox, SUBKIT_TYPECHECK_LOCK_DIR: locks },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(run.exitCode).toBe(0);
      expect(new TextDecoder().decode(run.stdout)).toContain("slot-1");
      expect(readdirSync(sandbox)).toEqual([]);
      expect(readdirSync(locks)).toEqual([]);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
      rmSync(locks, { recursive: true, force: true });
    }
  });

  test("finds the repository's tsc when node_modules/.bin is not on PATH", () => {
    const locks = mkdtempSync(join(tmpdir(), "typecheck-locks-"));
    try {
      const run = Bun.spawnSync(["bash", "scripts/typecheck.sh", "tsc", "--version"], {
        cwd: ROOT,
        env: {
          HOME: process.env.HOME ?? tmpdir(),
          PATH: "/usr/local/bin:/usr/bin:/bin",
          SUBKIT_TYPECHECK_LOCK_DIR: locks,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(new TextDecoder().decode(run.stderr)).not.toContain("command not found");
      expect(run.exitCode).toBe(0);
      expect(new TextDecoder().decode(run.stdout)).toMatch(/^Version \d+\.\d+/);
    } finally {
      rmSync(locks, { recursive: true, force: true });
    }
  });

  test("without an override every sandbox shares /tmp/subkit-typecheck", async () => {
    const script = await Bun.file(join(ROOT, "scripts/typecheck.sh")).text();
    expect(script).toMatch(/^root="\$\{SUBKIT_TYPECHECK_LOCK_DIR:-\/tmp\/subkit-typecheck\}"$/m);
    expect(script).not.toContain("TMPDIR");
  });
});
