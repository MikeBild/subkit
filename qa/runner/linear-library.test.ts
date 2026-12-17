import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the node fixture can read the extracted library across UIDs while runtime stays private", () => {
  const script = readFileSync("qa/exploratory/recipes-linear/run.sh", "utf8");
  const extract = script.slice(script.indexOf("tar -xzf"), script.indexOf("SUBKIT_ALLOW_MOCK=1"));
  expect(script.indexOf("openssl dgst -sha512")).toBeGreaterThan(0);
  expect(script.indexOf("tar -xzf")).toBeGreaterThan(script.indexOf("openssl dgst -sha512"));
  const root = mkdtempSync(join(tmpdir(), "linear-lib-"));
  const mode = (path: string) => statSync(join(root, path)).mode & 0o777;
  try {
    mkdirSync(join(root, "package/lib"), { recursive: true });
    writeFileSync(join(root, "package/lib/index.js"), "", { mode: 0o644 });
    const result = Bun.spawnSync(
      [
        "bash",
        "-ec",
        `umask 077
export QA_RUNTIME="$PWD" FIXTURE_LIB="$PWD/graphql"
mkdir graphql
tar -czf graphql-16.11.0.tgz package
${extract}
touch private`,
      ],
      { cwd: root },
    );
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    expect(mode("graphql")).toBe(0o755);
    expect(mode("graphql/lib")).toBe(0o755);
    expect(mode("graphql/lib/index.js")).toBe(0o644);
    expect(mode(".")).toBe(0o700);
    expect(mode("private")).toBe(0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
