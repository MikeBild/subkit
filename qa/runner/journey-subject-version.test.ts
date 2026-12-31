import { afterEach, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { installSubject } from "./adapters/subject.ts";
import { mainTag, type Subject } from "./core/subject.ts";

// Bug #1645: a main subject is tagged v<version>-main.<sha> while its engine reports the plain
// version. Journeys derived the expected version from the tag and stopped at /health.

const qa = join(import.meta.dir, "..");
const version = "14.18.6";
const commit = "2936391fee47".padEnd(40, "0");
const token = "ab".repeat(32);

const journeys = [
  "exploratory/connector-oauth/journey.mjs",
  "exploratory/cockpit-help/cases.mjs",
  "exploratory/execution-stats/journey.mjs",
  "exploratory/file-data-management/journey.mjs",
  "exploratory/chat-composer-handoff/cases.mjs",
  "exploratory/credential-rollback/journey.mjs",
  "exploratory/first-run-provider/journey.mjs",
  "exploratory/first-run-provider/fallback.mjs",
  "exploratory/categories/cases.mjs",
  "exploratory/chat-consent/journey.mjs",
  "exploratory/cockpit-object-context/journey.mjs",
  "exploratory/connectors/cases.mjs",
  "exploratory/google-calendar-workflow/journey.mjs",
  "exploratory/installed-cockpit-positive/journey.mjs",
  "exploratory/keyboard-cockpit/cases.mjs",
  "exploratory/skill-candidate-decisions/bulk.mjs",
  "exploratory/skill-candidate-decisions/pagination.mjs",
  "exploratory/subscription-deliveries/journey.mjs",
  "exploratory/vault-connector-rotation/journey.mjs",
  "exploratory/workflow-history/cases.mjs",
  "finance/operating/journey.mjs",
  // These compare with PIN.version from qa/release-pin.mjs.
  "exploratory/skill-candidate-decisions/journey.mjs",
  "exploratory/task-owner-lifecycle/journey.mjs",
  "exploratory/workspace-rename/journey.mjs",
];

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A checkout with the journey and its shared modules, so the release pin is not written into this one. */
async function checkout(journey: string, root: string) {
  const shared = (await readdir(join(qa, "exploratory"))).filter((name) => name.endsWith(".mjs"));
  for (const path of [
    "lib",
    "release-pin.mjs",
    dirname(journey),
    ...shared.map((name) => `exploratory/${name}`),
  ]) {
    await cp(join(qa, path), join(root, "qa", path), { recursive: true });
  }
}

/** The environment the runner hands to a suite for this subject. */
async function subjectEnv(kind: Subject["kind"], root: string) {
  const assets = join(root, "assets");
  await mkdir(join(root, "qa/coverage"), { recursive: true });
  await mkdir(assets);
  for (const name of [
    "engine_linux_x64",
    "SHA256SUMS",
    "SHA256SUMS.sig",
    "subject-public-key.pem",
  ]) {
    await writeFile(join(assets, name), "fixture");
  }
  const subject: Subject = {
    kind,
    tag: kind === "main" ? mainTag(version, commit) : `v${version}`,
    version,
    commit,
    engineImage: `fixture:${version}`,
    artifactSha256: "b".repeat(64),
    assetDigests: {},
    ...(kind === "main" ? { assetsDir: assets } : {}),
  };
  return installSubject(root, subject, join(root, "subject.json"));
}

/** Runs a journey against an engine that only answers /health and returns the paths it called. */
async function requestsOf(journey: string, kind: Subject["kind"], engineVersion: string) {
  const root = await mkdtemp(join(tmpdir(), "journey-version-"));
  scratch.push(root);
  await checkout(journey, root);
  const selected = await subjectEnv(kind, root);
  await writeFile(join(root, "engine.log"), `subkit init --token ${token}\n`);
  await writeFile(join(root, "playwright.mjs"), "export const chromium = {};\n");
  const paths: string[] = [];
  const engine = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      paths.push(pathname);
      if (pathname === "/health") return Response.json({ version: engineVersion });
      if (pathname === "/ready") return Response.json({ status: "ready" });
      return Response.json({ code: "stub" }, { status: 503 });
    },
  });
  try {
    const child = Bun.spawn(["node", join(root, "qa", journey)], {
      cwd: root,
      env: {
        ...selected,
        PATH: process.env.PATH ?? "",
        HOME: root,
        QA_BASE: `http://127.0.0.1:${engine.port}`,
        QA_RUNTIME: root,
        QA_RESULTS: root,
        QA_USAGE_OUTPUT: root,
        QA_PLAYWRIGHT_MODULE: join(root, "playwright.mjs"),
        QA_FIRST_OUTPUT: root,
        QA_VAULT_OUTPUT: root,
        QA_FIRST_CLI_HOME: root,
        QA_FIRST_BOOTSTRAP: token,
        QA_FIXTURE_A: "fixture-a",
        QA_FIXTURE_B: "fixture-b",
      },
      stdout: "ignore",
      stderr: "ignore",
    });
    await child.exited;
  } finally {
    await engine.stop(true);
  }
  return paths.filter((path) => path !== "/ready");
}

describe("bug #1645: the /health version check of the exploratory journeys", () => {
  for (const journey of journeys) {
    for (const kind of ["main", "release"] as const) {
      test(`${journey} continues past /health on a ${kind} subject`, async () => {
        const paths = await requestsOf(journey, kind, version);
        expect(paths[0]).toBe("/health");
        expect(paths.length).toBeGreaterThan(1);
      }, 30_000);

      test(`${journey} stops at /health when a ${kind} subject runs another version`, async () => {
        expect(await requestsOf(journey, kind, "14.18.5")).toEqual(["/health"]);
      }, 30_000);
    }
  }
});

describe("subjectEngineVersion", () => {
  const expected = async (env: Record<string, string>): Promise<string> => {
    const helper = await import(
      new URL("../exploratory/subject-version.mjs", import.meta.url).href
    );
    return helper.subjectEngineVersion(env);
  };
  const main = `v${version}-main.2936391fee47`;

  test("takes the version the runner passes next to a release tag or a main tag", async () => {
    for (const tag of [`v${version}`, main]) {
      expect(await expected({ QA_RELEASE_TAG: tag, QA_VERSION: version })).toBe(version);
      expect(await expected({ QA_RELEASE: JSON.stringify({ tag, version }) })).toBe(version);
    }
  });

  test("reads a published release without version metadata from its tag", async () => {
    expect(await expected({ QA_RELEASE: JSON.stringify({ tag: "v12.1.6" }) })).toBe("12.1.6");
    expect(await expected({ QA_RELEASE_TAG: "v12.1.6" })).toBe("12.1.6");
  });

  test("refuses a main tag without version metadata", async () => {
    await expect(expected({ QA_RELEASE_TAG: main })).rejects.toThrow("names no engine version");
  });

  test("refuses a tag that does not belong to the version", async () => {
    for (const tag of [
      "v14.18.5",
      "v14.18.5-main.2936391fee47",
      `v${version}0`,
      `v${version}-main.2936391`,
      `v${version}-main.not-a-commit`,
      `v${version}-rc.1`,
      version,
    ]) {
      await expect(expected({ QA_RELEASE_TAG: tag, QA_VERSION: version })).rejects.toThrow(
        "does not match",
      );
    }
  });

  test("refuses a subject without a tag", async () => {
    await expect(expected({ QA_VERSION: version })).rejects.toThrow("names no tag");
  });
});
