import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// bug #1611: the hosted Desktop job had no Playwright, so the sign-in driver ended at
// "attach-browser" with no cause. Its receipt now names the stage that failed and why.
const ROOT = join(import.meta.dir, "..", "..");
const SCRIPT = join(ROOT, "qa/desktop/nightly/browser-signin-cdp.mjs");
const ORIGIN = "http://localhost:54321";
const ISSUER = "http://127.0.0.1:54322";
const dir = mkdtempSync(join(tmpdir(), "browser-signin-cdp-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const drive = (playwrightModule: string, name: string) => {
  const output = join(dir, `${name}.json`);
  const run = Bun.spawnSync(["node", SCRIPT, "http://127.0.0.1:9222", ORIGIN, ISSUER, output], {
    env: { ...process.env, QA_PLAYWRIGHT_MODULE: playwrightModule },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { exitCode: run.exitCode, receipt: JSON.parse(readFileSync(output, "utf8")) };
};

test("a missing Playwright module ends at load-playwright and records the module error", () => {
  const { exitCode, receipt } = drive(join(dir, "absent.mjs"), "absent");
  expect(exitCode).toBe(1);
  expect(receipt.status).toBe("inconclusive");
  expect(receipt.callbackForged).toBe(false);
  expect(receipt.reason).toBe("load-playwright");
  expect(receipt.error).toContain("ERR_MODULE_NOT_FOUND");
  expect(receipt.error.length).toBeLessThanOrEqual(300);
});

test("a failing CDP attach ends at attach-browser and records a bounded error without the local origins", () => {
  const stub = join(dir, "refusing-playwright.mjs");
  writeFileSync(
    stub,
    `export const chromium = { connectOverCDP: async () => { throw new Error(` +
      `"connect ECONNREFUSED while ${ORIGIN}/v1/identity/login/start?code=fixture-secret and ${ISSUER} waited? " + "x".repeat(1000)); } };\n`,
  );
  const { exitCode, receipt } = drive(stub, "refusing");
  expect(exitCode).toBe(1);
  expect(receipt.reason).toBe("attach-browser");
  expect(receipt.error).toContain(
    "connect ECONNREFUSED while <local engine>/v1/identity/login/start?<redacted> and <local issuer> waited? x",
  );
  expect(receipt.error).not.toContain("fixture-secret");
  expect(receipt.error).not.toContain("54321");
  expect(receipt.error).not.toContain("54322");
  expect(receipt.error.length).toBeLessThanOrEqual(300);
});
