import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import { validateSubject } from "./core/subject.ts";

// QA-14476: desktop-personal-on-installs-browser joins the signed-release desktop-nightly suite.
const ID = "desktop-personal-on-installs-browser";
const release = validateSubject({
  kind: "release",
  tag: "v14.18.3",
  version: "14.18.3",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.18.3",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

test("AC-3: the journey is automated in desktop-nightly on the signed release", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const journey = catalog.journeys.find((entry) => entry.id === ID);
  expect(journey?.status).toBe("automated");
  expect(journey?.suite).toBe("desktop-nightly");
  expect(catalog.suites["desktop-nightly"]?.cases).toContain(ID);
  expect(journey?.criteria).toEqual([
    "The browser installs with zero allowed websites.",
    "The device reports browser for personal use.",
  ]);
  const selected = selectSuites(catalog, { platform: "macos-arm64", subject: release, only: [ID] });
  expect(selected.map((entry) => entry.name)).toEqual(["desktop-nightly"]);
  const listed = Bun.spawnSync(["python3", "qa/desktop/nightly/run.py", "--list", "--only", ID]);
  expect(listed.exitCode).toBe(0);
  expect(JSON.parse(listed.stdout.toString()).ids).toEqual([ID]);
});

test("AC-3: the readback verdicts reject an install with a website, no runtime or no report", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/test_personal_browser.py"],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});

test("edge: off Apple Silicon macOS the suite exits 77 (blocked), not failed", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync(["python3", "qa/desktop/nightly/local.py", "--only", ID]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});
