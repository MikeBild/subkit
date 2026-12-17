import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = readFileSync(
  new URL("../.github/workflows/pr-check.yml", import.meta.url),
  "utf8",
);
const block = workflow
  .split("- name: Install Chromium for affected browser tests")[1]!
  .split("- name:")[0]!
  .split("run: |\n")[1]!;
function provision(dir: string, bunx: string) {
  writeFileSync(join(dir, "bunx"), `#!/bin/bash\n${bunx}\n`, { mode: 0o700 });
  writeFileSync(join(dir, "sleep"), "#!/bin/bash\nexit 0\n", { mode: 0o700 });
  return Bun.spawnSync(["bash", "-e", "-c", block], {
    cwd: dir,
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_WORKSPACE: join(import.meta.dir, "..") },
  });
}

for (const path of [
  "tests/e2e/example.test.ts",
  "apps/engine/src/auth/local-passkey.int.test.ts",
  "tests/e2e/calm-state.e2e.test.tsx",
  "tests/e2e/calm-technical.e2e.test.tsx",
  "tests/e2e/calm-timeline.e2e.test.ts",
  "apps/cockpit/src/lib/i18n-glossary.test.ts",
  "packages/ui/src/test/calm-state.test.tsx",
  "apps/cockpit/src/features/audit/ui/calm-technical.test.tsx",
])
  test(`affected shard provisions only required browser for ${path}`, () => {
    const dir = mkdtempSync(join(tmpdir(), "browser-shard-"));
    try {
      writeFileSync(join(dir, "shard.txt"), path + "\n");
      const result = provision(dir, 'printf "%s\\n" "$*"');
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString().trim()).toBe(
        !path.startsWith("tests/e2e/") && !path.includes("local-passkey")
          ? ""
          : "--no-install playwright install --with-deps chromium",
      );
      expect(workflow.indexOf("Install Chromium for affected browser tests")).toBeLessThan(
        workflow.indexOf("Run the shard and compare failures"),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

test("a Chromium installation failure fails provisioning", () => {
  const dir = mkdtempSync(join(tmpdir(), "browser-shard-"));
  try {
    writeFileSync(join(dir, "shard.txt"), "tests/e2e/calm-state.e2e.test.tsx\n");
    const result = provision(dir, "exit 23");
    expect(result.exitCode).toBe(23);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
