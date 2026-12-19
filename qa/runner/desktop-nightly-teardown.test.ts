import { expect, test } from "bun:test";

test("bug #1589: the desktop nightly waits for an exiting Desktop and prepares the browser for every needs_browser journey", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/teardown_wait_test.py"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
}, 120_000);
