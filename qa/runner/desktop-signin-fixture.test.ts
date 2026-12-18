import { expect, test } from "bun:test";

function unittest(path: string) {
  return Bun.spawnSync(["python3", "-m", "unittest", path], { stdout: "pipe", stderr: "pipe" });
}

test("bug #1581: the bundled sign-in fixture hands over a readback key and an Engine control", () => {
  const result = unittest("qa/desktop/nightly/signin_fixture_test.py");
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
});

test("bug #1581: engine-control stops and restarts the fixture Engine on the same origin and data", () => {
  const result = unittest("qa/desktop/signin_fixture_handoff_test.py");
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
}, 180_000);
