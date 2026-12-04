import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pkg from "../../package.json";

const root = resolve(import.meta.dir, "../..");

// Capture the compiler boundary without compiling the entire engine for each case.
function compileArguments(target: string, version: string | undefined): string[] {
  const bin = mkdtempSync(join(tmpdir(), "release-version-"));
  try {
    const compiler = join(bin, "bun");
    writeFileSync(
      compiler,
      `#!${process.execPath}\nconsole.log(JSON.stringify(process.argv.slice(2)));\n`,
    );
    chmodSync(compiler, 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
    delete env.ENGINE_VERSION;
    if (version !== undefined) env.ENGINE_VERSION = version;
    const result = Bun.spawnSync(
      [process.execPath, "scripts/run.ts", "build", target, "--skip-deps", "--outfile", "/unused"],
      { cwd: root, env, stdout: "pipe", stderr: "pipe" },
    );
    expect(result.exitCode).toBe(0);
    return JSON.parse(result.stdout.toString());
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

for (const target of ["engine", "subkit"]) {
  test(`bug #1022: ${target} embeds the complete signed release version`, () => {
    expect(compileArguments(target, "14.8.0-main.72648a09174f")).toContain(
      'BUILD_VERSION="14.8.0-main.72648a09174f"',
    );
  });

  test(`${target} preserves stable release versions`, () => {
    expect(compileArguments(target, "14.8.0")).toContain('BUILD_VERSION="14.8.0"');
  });

  test(`${target} defaults to the package version without a release override`, () => {
    for (const version of [undefined, ""]) {
      expect(compileArguments(target, version)).toContain(`BUILD_VERSION="${pkg.version}"`);
    }
  });
}
