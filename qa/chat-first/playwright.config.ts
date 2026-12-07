import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { evidenceDir, storagePath } from "./engine.ts";

const base = process.env.QA_BASE ?? "http://127.0.0.1:3000";
const update = process.env.QA_UPDATE_BASELINES === "1";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.journey.ts",
  globalSetup: "./setup.ts",
  globalTimeout: 25 * 60_000,
  outputDir: join(evidenceDir(), "playwright"),
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  forbidOnly: true,
  updateSnapshots: update ? "all" : "none",
  reporter: [["list"], ["./receipt-reporter.ts"]],
  expect: {
    timeout: 20_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    baseURL: base,
    storageState: storagePath(),
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
});
