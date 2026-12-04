import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import { validateSubject } from "./core/subject.ts";

const ids = ["desktop-correct-malformed-invitation-input", "desktop-language-persists"];
const subject = validateSubject({
  kind: "release",
  tag: "v14.8.0",
  version: "14.8.0",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.8.0",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

test("AC-3: each desktop journey selects the signed-release suite", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  for (const id of ids) {
    const selected = selectSuites(catalog, { platform: "macos-arm64", subject, only: [id] });
    expect(selected.map((s) => s.name)).toEqual(["desktop-nightly"]);
    expect(catalog.journeys.find((j) => j.id === id)?.status).toBe("automated");
    const listed = Bun.spawnSync(["python3", "qa/desktop/nightly/run.py", "--list", "--only", id]);
    expect(listed.exitCode).toBe(0);
    expect(JSON.parse(listed.stdout.toString()).ids).toEqual([id]);
  }
});

test("AC-3: unsupported host reports missing native capability", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync(["python3", "qa/desktop/nightly/local.py", "--only", ids[0]!]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});

test("AC-1/AC-2: native readback rejects incorrect product observations", () => {
  const result = Bun.spawnSync([
    "python3",
    "-m",
    "unittest",
    "discover",
    "-s",
    "qa/desktop/nightly",
    "-p",
    "test_input_preferences.py",
  ]);
  expect(result.exitCode).toBe(0);
});
