import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { blockedByEnvironment, selectSuites } from "./core/plan.ts";
import { mainTag, validateSubject } from "./core/subject.ts";

// QA-14485: three desktop journeys whose criteria the signed app's main process decides (the ask, the
// allowance file, restarting the runner, a relaunch), so they join the signed-release desktop-nightly suite
// (qa/desktop/nightly/{terminal_ask,website_runner,relaunch_ask}.py).
const TERMINAL_ID = "desktop-terminal-never-asked";
const WEBSITE_ID = "desktop-new-website-keeps-runner-running";
const RELAUNCH_ID = "desktop-allowed-app-survives-relaunch";
const CRITERIA = {
  [TERMINAL_ID]: ["Terminal is refused.", "No ask appears."],
  [WEBSITE_ID]: ["The runner does not restart.", "The new website applies at once."],
  [RELAUNCH_ID]: ["The app stays allowed after a relaunch.", "No new ask appears."],
} as const;
const IDS = [TERMINAL_ID, WEBSITE_ID, RELAUNCH_ID];
const signedRelease = validateSubject({
  kind: "release",
  tag: "v14.18.7",
  version: "14.18.7",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.18.7",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

test("AC-1/AC-2/AC-3: the three journeys run in desktop-nightly with their criteria unchanged", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  for (const id of IDS) {
    const journey = catalog.journeys.find((entry) => entry.id === id);
    expect(journey?.status).toBe("automated");
    expect(journey?.suite).toBe("desktop-nightly");
    expect(journey?.criteria).toEqual([...CRITERIA[id as keyof typeof CRITERIA]]);
    expect(journey?.channel).toContain("HTTP readback of the device");
    expect(catalog.suites["desktop-nightly"]?.cases).toContain(id);
    const selected = selectSuites(catalog, {
      platform: "macos-arm64",
      subject: signedRelease,
      only: [id],
    });
    expect(selected.map((entry) => entry.name)).toEqual(["desktop-nightly"]);
  }
});

test("AC-1/AC-2/AC-3: each catalog source points at the journey's id in the nightly DSL", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const lines = (await Bun.file("qa/desktop/nightly/journeys.py").text()).split("\n");
  for (const id of IDS) {
    const source = catalog.journeys.find((entry) => entry.id === id)?.source;
    expect(source?.path).toBe("qa/desktop/nightly/journeys.py");
    expect(lines[(source?.line ?? 0) - 1]?.trim()).toBe(`id="${id}",`);
  }
});

test("AC-4: the nightly runner lists the three journeys", () => {
  const listed = Bun.spawnSync([
    "python3",
    "qa/desktop/nightly/run.py",
    "--list",
    "--only",
    ...IDS,
  ]);
  expect(listed.exitCode).toBe(0);
  expect(JSON.parse(listed.stdout.toString()).ids).toEqual(IDS);
});

test("AC-1/AC-2/AC-3: the verdicts and scripted models reject every violated criterion", () => {
  const result = Bun.spawnSync(
    [
      "python3",
      "-m",
      "unittest",
      "qa/desktop/nightly/test_terminal_ask.py",
      "qa/desktop/nightly/test_website_runner.py",
      "qa/desktop/nightly/test_relaunch_ask.py",
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});

test("edge: off Apple Silicon macOS the three journeys exit 77 (blocked), not failed", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync(["python3", "qa/desktop/nightly/local.py", "--only", ...IDS]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});

test("AC-4/edge: a local run on main reports each journey as blocked with the missing environment", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const main = validateSubject({
    kind: "main",
    tag: mainTag("14.18.7", "a".repeat(40)),
    version: "14.18.7",
    commit: "a".repeat(40),
    engineImage: "subkit-qa-subject:main",
    artifactSha256: "b".repeat(64),
    assetsDir: "/tmp/subject",
    assetDigests: {},
  });
  for (const id of IDS) {
    for (const platform of ["linux-x64", "macos-arm64"] as const) {
      expect(blockedByEnvironment(catalog, platform, main, [id])).toEqual([
        {
          suite: "desktop-nightly",
          reason: `desktop-nightly runs on macos-arm64 for a release subject; this run is ${platform} with a main subject`,
          cases: [id],
        },
      ]);
    }
  }
});
