import { expect, test } from "bun:test";

test("bug #1611: the desktop browser readiness probe waits for Chrome's CDP endpoint and retries the first open after the default-browser switch", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/browser_readiness_test.py"],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
}, 120_000);
