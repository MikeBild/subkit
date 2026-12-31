import { expect, test } from "bun:test";

test("bug #1791: the update restart and a leftover Desktop never block the next journey, a foreign Desktop stays untouched", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/update_restart_test.py"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}, 120_000);
