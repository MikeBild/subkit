import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("the release model command uses its fixtures with no provider credentials", () => {
  const script = fileURLToPath(new URL("../release-model-contract.ts", import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    env: { PATH: process.env.PATH, NODE_ENV: "test" },
    encoding: "utf8",
    timeout: 30_000,
  });
  expect(result.status, result.stderr).toBe(0);
  for (const id of ["workflow.schema", "judge.schema", "tool.examples"]) {
    expect(result.stdout).toContain(`PASS ${id} `);
  }
});
