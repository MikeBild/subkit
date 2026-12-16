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

test("AC-3: uploaded desktop receipt retains actual artifact identity and native verdicts", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { executeSuite } = await import("./adapters/suite.ts");
  const workDir = await mkdtemp(join(tmpdir(), "desktop-receipt-"));
  const identity = { tag: "v14.8.0", dmg_sha256: "b".repeat(64), product_commit: "a".repeat(40) };
  const verdict = {
    id: ids[1],
    language_diagnostics: {
      source: "ax",
      first_failed_step: { phase: 0, index: 1, op: "navigate_settings" },
      observations: [
        {
          phase: 0,
          index: 1,
          first_missing: "settings-menu-ambiguous",
          settings_menu: { status: "ambiguous", matches: 2, enabled: false },
          activation: {
            requested: true,
            completed: true,
            same_process: true,
            same_bundle: true,
            error: false,
          },
          before_activation: {
            observed: false,
            visible_windows: 1,
            web_area: false,
            windows: [],
          },
          navigation: {
            entry_ready: false,
            frontmost: null,
            event_access: null,
            shortcut_posted: false,
          },
          entry_surface: {
            observed: false,
            windows: [{ markers: [], roles: { AXWindow: 1, AXGroup: 9, AXButton: 3 } }],
          },
          controls: [],
          settings_surface: {
            observed: false,
            windows: [{ markers: ["connect-form"], roles: { AXButton: 3 } }],
          },
        },
      ],
    },
    status: "inconclusive",
    assertions: [{ observed: "validation message", channel: "ax" }],
  };
  try {
    const execution = await executeSuite(
      "desktop-nightly",
      {
        kind: "desktop",
        platform: "macos-arm64",
        budgetMinutes: 1,
        subjects: ["release"],
        cases: ids,
        command: [
          "python3",
          "-c",
          `
import json, os
from pathlib import Path
root = Path(os.environ['QA_EVIDENCE'])
case = root / 'nightly' / '${ids[1]}'
case.mkdir(parents=True)
(case / 'result.json').write_text(${JSON.stringify(JSON.stringify(verdict))})
(root / 'desktop-subject.json').write_text(${JSON.stringify(JSON.stringify(identity))})
`,
        ],
      },
      {
        journeys: parseCatalog(await Bun.file("qa/journeys/catalog.json").json()).journeys,
        root: process.cwd(),
        workDir,
        subject,
        subjectEnv: {},
        ports: [18001, 18002, 18003],
      },
    );
    const receipt = await Bun.file(join(execution.evidenceDir, "receipts.json")).json();
    expect(receipt.subject).toEqual(identity);
    expect(receipt.cases).toEqual([verdict]);
    expect(execution.run.receipt).toEqual(receipt);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("AC-3: archived receipt retains preflight operands when no native case starts", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { executeSuite } = await import("./adapters/suite.ts");
  const workDir = await mkdtemp(join(tmpdir(), "desktop-preflight-"));
  const preflight = {
    source: "native-suite-preflight",
    bundle_basename: "SubKit.app",
    expected_version: "14.11.3",
    plist_version_repr: "'14.11.2'",
    plist_version_type: "str",
    matches: false,
  };
  const outerPreflight = {
    signature: { status: "failed", exit_code: 1 },
    expected_version: "14.11.2",
    plist_version_repr: "'14.11.2'",
    plist_version_type: "str",
    version_matches: true,
    bundle_basename: "SubKit.app",
    selected_cases: [ids[1]],
  };
  try {
    const execution = await executeSuite(
      "desktop-nightly",
      {
        kind: "desktop",
        platform: "macos-arm64",
        budgetMinutes: 1,
        subjects: ["release"],
        cases: ids,
        command: [
          "python3",
          "-c",
          `
import os, sys
from pathlib import Path
(Path(os.environ['QA_EVIDENCE']) / 'desktop-preflight.json').write_text(${JSON.stringify(JSON.stringify(preflight))})
(Path(os.environ['QA_EVIDENCE']) / 'release-isolation.json').write_text('{"read_only":true,"detached":true}')
(Path(os.environ['QA_EVIDENCE']) / 'desktop-outer-preflight.json').write_text(${JSON.stringify(JSON.stringify(outerPreflight))})
sys.exit(77)
`,
        ],
      },
      {
        journeys: parseCatalog(await Bun.file("qa/journeys/catalog.json").json()).journeys,
        root: process.cwd(),
        workDir,
        subject,
        subjectEnv: {},
        ports: [18001, 18002, 18003],
      },
    );
    const receipt = await Bun.file(join(execution.evidenceDir, "receipts.json")).json();
    expect(receipt.isolation).toEqual({ read_only: true, detached: true });
    expect(receipt.outer_preflight).toEqual(outerPreflight);
    expect(receipt.preflight).toEqual(preflight);
    expect(receipt.cases).toEqual([]);
    expect(execution.run.exitCode).toBe(77);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("AC-3: desktop teardown and exit failures cannot pass; product failures survive", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { executeSuite } = await import("./adapters/suite.ts");
  const { assessSuite } = await import("./core/outcome.ts");
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  for (const id of ids) {
    for (const mode of ["clean", "exit", "profile", "runtime", "product-failure"]) {
      const workDir = await mkdtemp(join(tmpdir(), "desktop-cleanup-"));
      try {
        const suite = {
          ...catalog.suites["desktop-nightly"]!,
          cases: [id],
          command: [
            "python3",
            "-c",
            `
import json, os, sys
from pathlib import Path
root = Path(os.environ['QA_EVIDENCE'])
case = root / 'nightly' / '${id}'
case.mkdir(parents=True)
(case / 'result.json').write_text(json.dumps({'id':'${id}', 'status':'${mode === "product-failure" ? "failed" : "passed"}', 'reason':'original observation', 'teardown':{'profile_removed':${mode === "profile" ? "False" : "True"}, 'remaining_pids':[], 'folder_removed':True}}))
(root / 'teardown.json').write_text(json.dumps({'compose_down_exit':0,'remaining_project_resources':${mode === "runtime" || mode === "product-failure" ? 1 : 0}}))
sys.exit(${mode === "exit" || mode === "runtime" || mode === "product-failure" ? 1 : 0})
`,
          ],
        };
        const execution = await executeSuite("desktop-nightly", suite, {
          journeys: catalog.journeys,
          root: process.cwd(),
          workDir,
          subject,
          subjectEnv: {},
          ports: [18001, 18002, 18003],
          only: [id],
        });
        expect(execution.run.cleanupVerified).toBe(mode === "clean");
        const result = assessSuite(suite, execution.run);
        expect(result.outcome).toBe(
          mode === "clean" ? "passed" : mode === "product-failure" ? "regression" : "blocked",
        );
        if (mode === "product-failure")
          expect(result.cases[0]?.actual).toBe("original observation");
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    }
  }
});

test("AC-3: actual isolated wrapper removal outcomes reach the suite assessor", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { executeSuite } = await import("./adapters/suite.ts");
  const { assessSuite } = await import("./core/outcome.ts");
  const catalog = parseCatalog(await Bun.file("qa/journeys/catalog.json").json());
  for (const id of ids) {
    for (const failure of [null, "profile", "removal", "detach"]) {
      for (const verdict of ["passed", "failed"]) {
        const workDir = await mkdtemp(join(tmpdir(), "desktop-real-cleanup-"));
        try {
          const suite = {
            ...catalog.suites["desktop-nightly"]!,
            cases: [id],
            command: [
              "python3",
              "-c",
              `
import os, sys
sys.path.insert(0, 'qa/desktop/nightly')
from test_input_preferences import LocalReleaseTest
sys.exit(LocalReleaseTest().check_fresh_release('${id}', ${failure ? `'${failure}'` : "None"}, '${verdict}', os.environ['QA_RUNTIME']))
`,
            ],
          };
          const execution = await executeSuite("desktop-nightly", suite, {
            journeys: catalog.journeys,
            root: process.cwd(),
            workDir,
            subject,
            subjectEnv: {},
            ports: [18001, 18002, 18003],
            only: [id],
          });
          expect(execution.run.exitCode).toBe(failure ? 1 : 0);
          expect(execution.run.cleanupVerified).toBe(!failure);
          const result = assessSuite(suite, execution.run);
          expect(result.outcome).toBe(
            verdict === "failed" ? "regression" : failure ? "blocked" : "passed",
          );
          const receipt = await Bun.file(join(execution.evidenceDir, "receipts.json")).json();
          expect(receipt.teardown.remaining_project_resources).toBe(
            failure === "removal" || failure === "detach" ? 1 : 0,
          );
          expect(receipt.teardown.compose_down_exit).toBe(failure ? 1 : 0);
          expect(receipt.cases[0].status).toBe(verdict);
          expect(
            await Bun.file(join(execution.evidenceDir, "nightly", id, "profile/private")).exists(),
          ).toBe(false);
        } finally {
          await rm(workDir, { recursive: true, force: true });
        }
      }
    }
  }
}, 30_000);
