import { expect, test } from "bun:test";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import { validateSubject } from "./core/subject.ts";

const id = "chat-first-11-tray-capture-to-inbox-to-chat";
const subject = validateSubject({
  kind: "release",
  tag: "v14.8.0",
  version: "14.8.0",
  commit: "a".repeat(40),
  engineImage: "example.invalid/subkit:14.8.0",
  artifactSha256: "b".repeat(64),
  assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
});

test("AC-2/AC-3: the tray capture journey runs in the signed-release desktop suite", async () => {
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  const selected = selectSuites(catalog, { platform: "macos-arm64", subject, only: [id] });
  expect(selected.map((s) => s.name)).toEqual(["desktop-nightly"]);
  const journey = catalog.journeys.find((j) => j.id === id);
  expect(journey?.status).toBe("automated");
  expect(journey?.criteria).toEqual([
    "The tray shows connection state, Inbox count, open, capture, pause, settings and quit",
    "The capture appears in the Inbox within seconds",
    "“Review in chat” opens a conversation with the item as an @ reference",
  ]);
  const listed = Bun.spawnSync(["python3", "qa/desktop/nightly/run.py", "--list", "--only", id]);
  expect(listed.exitCode).toBe(0);
  expect(JSON.parse(listed.stdout.toString()).ids).toEqual([id]);
});

test("AC-3: an unsupported host reports the tray capture journey as missing native capability", () => {
  if (process.platform === "darwin") return;
  const result = Bun.spawnSync(["python3", "qa/desktop/nightly/local.py", "--only", id]);
  expect(result.exitCode).toBe(77);
  expect(result.stderr.toString()).toContain("Apple Silicon macOS");
});

test("AC-2: the tray capture verdict and HTTP readback reject incorrect product observations", () => {
  const result = Bun.spawnSync([
    "python3",
    "-m",
    "unittest",
    "discover",
    "-s",
    "qa/desktop/nightly",
    "-p",
    "test_tray_capture.py",
  ]);
  expect(result.exitCode).toBe(0);
});
