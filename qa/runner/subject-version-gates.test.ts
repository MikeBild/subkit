import { afterEach, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installSubject } from "./adapters/subject.ts";
import { mainTag, pinFile, type Subject } from "./core/subject.ts";

// Bug #1645, the same fault outside the /health checks of the Node journeys: wrappers, Python
// journeys and the release pin also derived the binary's version from the subject tag.

const repo = join(import.meta.dir, "../..");
const version = "14.18.6";
const kinds = ["main", "release"] as const;

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function directory() {
  const root = await mkdtemp(join(tmpdir(), "version-gate-"));
  scratch.push(root);
  return root;
}

const subjectOf = (kind: Subject["kind"], assetsDir: string): Subject => {
  const commit = "2936391fee47".padEnd(40, "0");
  return {
    kind,
    tag: kind === "main" ? mainTag(version, commit) : `v${version}`,
    version,
    commit,
    engineImage: `fixture:${version}`,
    artifactSha256: "b".repeat(64),
    assetDigests: {},
    ...(kind === "main" ? { assetsDir } : {}),
  };
};

/** The environment the runner hands to a suite for this subject. */
async function subjectEnv(kind: Subject["kind"], root: string) {
  await mkdir(join(root, "qa/coverage"), { recursive: true });
  for (const name of [
    "engine_linux_x64",
    "SHA256SUMS",
    "SHA256SUMS.sig",
    "subject-public-key.pem",
  ]) {
    await writeFile(join(root, name), "fixture");
  }
  const selected = await installSubject(root, subjectOf(kind, root), join(root, "subject.json"));
  return { ...selected, PATH: process.env.PATH ?? "", HOME: root, QA_RUNTIME: root };
}

/** A CLI that prints this version, fails every other command and logs its arguments. */
async function fakeCli(path: string, reported: string) {
  await writeFile(
    path,
    `#!/bin/sh\necho "$@" >> "${path}.log"\n[ "$1" = --version ] && echo ${reported}\n`,
    { mode: 0o700 },
  );
}

/** The version gates as they stand in the wrappers; the lines run unchanged. */
const line = (pattern: RegExp) => (source: string) =>
  source.split("\n").filter((text) => pattern.test(text));
const cliGate = line(/^(\[\[|test|bash) .*--version\)/);
const engineGate = line(/^\[\[ \$engine_version == /);
const providerGate = (source: string) => [
  source.slice(
    source.indexOf("read -r release_tag release_version"),
    source.indexOf('export QA_RELEASE_TAG="$release_tag"'),
  ),
  ...cliGate(source),
];
const healthGate = (source: string) =>
  line(/jq -e --arg version /)(source).map((text) => `cat "$QA_RUNTIME/health.json" | ${text}`);
const clipperGate = (source: string) => [
  'release_json="$QA_RUNTIME/subject.json"; tag="$QA_RELEASE_TAG"; commit=fixture; unset QA_VERSION',
  ...line(/^version=|^export .*QA_VERSION=/)(source),
  'test "$QA_VERSION" = "$("$SUBKIT_CLI" --version)"',
];

const wrappers: [string, (source: string) => string[]][] = [
  ["qa/exploratory/connectors/run.sh", cliGate],
  ["qa/exploratory/google-chat-setup/run.sh", cliGate],
  ["qa/exploratory/google-chat-setup/run.sh", engineGate],
  ["qa/exploratory/notifications/run.sh", cliGate],
  ["qa/exploratory/notifications/run.sh", engineGate],
  ["qa/exploratory/recipes-linear/run.sh", cliGate],
  ["qa/exploratory/recipes-linear/run.sh", engineGate],
  ["qa/exploratory/recipes-tickets/run.sh", cliGate],
  ["qa/exploratory/recipes-tickets/run.sh", engineGate],
  ["qa/airtable/run.sh", providerGate],
  ["qa/intercom/run.sh", providerGate],
  ["qa/notion/run.sh", providerGate],
  ["qa/twilio/run.sh", providerGate],
  ["qa/cloud/operator-managed.sh", healthGate],
  ["qa/exploratory/clipper-nightly/run.sh", clipperGate],
];
const gateNames = new Map<unknown, string>([
  [cliGate, "CLI"],
  [engineGate, "engine"],
  [providerGate, "CLI"],
  [healthGate, "/health"],
  [clipperGate, "extension"],
]);

async function gateExit(
  script: string,
  gate: (source: string) => string[],
  kind: Subject["kind"],
  reported: string,
) {
  const root = await directory();
  const env = await subjectEnv(kind, root);
  await fakeCli(join(root, "subkit"), reported);
  await writeFile(join(root, "health.json"), JSON.stringify({ version: reported }));
  const lines = gate(await readFile(join(repo, script), "utf8"));
  expect(lines.length).toBeGreaterThan(0);
  const body = ["set -euo pipefail", `engine_version="subkit ${reported}"`, "label=gate", ...lines];
  const child = Bun.spawn(["bash", "-c", body.join("\n")], {
    cwd: repo,
    env: { ...env, output: root, SUBKIT_CLI: join(root, "subkit"), QA_CLI: join(root, "subkit") },
    stdout: "ignore",
    stderr: "ignore",
  });
  return child.exited;
}

describe("bug #1645: version gates of the shell wrappers", () => {
  for (const [script, gate] of wrappers) {
    for (const kind of kinds) {
      test(`${script} ${gateNames.get(gate)} gate accepts only the ${kind} subject's version`, async () => {
        expect(await gateExit(script, gate, kind, version)).toBe(0);
        expect(await gateExit(script, gate, kind, "14.18.5")).not.toBe(0);
      });
    }
  }
});

/** Runs a journey against an engine that reports this version and returns the paths it called. */
async function run(
  command: string[],
  kind: Subject["kind"],
  reported: string,
  extra: Record<string, string> = {},
) {
  const root = await directory();
  const env = await subjectEnv(kind, root);
  await mkdir(join(root, "evidence"));
  await fakeCli(join(root, "subkit-linux-x64"), reported);
  await writeFile(join(root, "pexpect.py"), "");
  const paths: string[] = [];
  const engine = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      paths.push(pathname);
      if (pathname === "/ready") return Response.json({ status: "ready", version: reported });
      if (pathname === "/v1/bootstrap/complete") return Response.json({ api_key: "synthetic" });
      return Response.json({ code: "stub" }, { status: 503 });
    },
  });
  for (const label of ["a", "b"]) {
    await writeFile(
      join(root, `${label}.env`),
      `SUBKIT_HOST_PORT=${engine.port}\nSUBKIT_BOOTSTRAP_KEY=synthetic\n`,
    );
  }
  try {
    const cli = join(root, "subkit-linux-x64");
    await Bun.spawn(command, {
      cwd: repo,
      env: {
        ...env,
        PYTHONPATH: root,
        PYTHONDONTWRITEBYTECODE: "1",
        QA_BASE: `http://127.0.0.1:${engine.port}`,
        QA_CLI: cli,
        QA_FIRST_CLI: cli,
        QA_FIRST_CLI_HOME: root,
        QA_FIRST_OUTPUT: root,
        QA_FIRST_BOOTSTRAP: "synthetic",
        SUBKIT_BOOTSTRAP_KEY: "synthetic",
        SUBKIT_API_KEY: "synthetic",
        ...extra,
      },
      stdout: "ignore",
      stderr: "ignore",
    }).exited;
    const calls = await readFile(`${cli}.log`, "utf8").catch(() => "");
    return { paths, calls: calls.trim().split("\n") };
  } finally {
    await engine.stop(true);
  }
}

describe("bug #1645: version gates of the CLI and Python journeys", () => {
  for (const kind of kinds) {
    test(`cli-support continues past the CLI version on a ${kind} subject only when it matches`, async () => {
      const command = ["python3", "qa/exploratory/cli-support/journey.py"];
      expect((await run(command, kind, version)).calls).toEqual(["--version", "--help"]);
      expect((await run(command, kind, "14.18.5")).calls).toEqual(["--version"]);
    });

    test(`cli-profile-workspaces continues past /ready on a ${kind} subject only when it matches`, async () => {
      const command = ["python3", "qa/exploratory/cli-profile-workspaces/journey.py"];
      expect((await run(command, kind, version)).paths.slice(0, 2)).toEqual([
        "/ready",
        "/v1/bootstrap/complete",
      ]);
      expect((await run(command, kind, "14.18.5")).paths).toEqual(["/ready"]);
    });

    test(`cli-admin continues past the CLI version on a ${kind} subject only when it matches`, async () => {
      const command = ["node", "qa/exploratory/cli-admin/journey.mjs"];
      expect((await run(command, kind, version)).paths.length).toBeGreaterThan(1);
      expect((await run(command, kind, "14.18.5")).paths).toEqual(["/v1/bootstrap/complete"]);
    });

    test(`intake-cli-recovery continues past the CLI version on a ${kind} subject only when it matches`, async () => {
      const command = ["node", "qa/exploratory/intake-cli-recovery/journey.mjs"];
      expect((await run(command, kind, version)).paths.length).toBeGreaterThan(0);
      expect((await run(command, kind, "14.18.5")).paths).toEqual([]);
    });
  }
});

describe("bug #1645: PIN.version", () => {
  const pinVersion = async (pin: Record<string, unknown>) => {
    const root = await directory();
    await mkdir(join(root, "coverage"));
    await cp(join(repo, "qa/release-pin.mjs"), join(root, "release-pin.mjs"));
    await writeFile(join(root, "coverage/release-pin.json"), JSON.stringify(pin));
    return (await import(join(root, "release-pin.mjs"))).PIN.version;
  };

  test("is the engine version of a main and of a release pin", async () => {
    for (const kind of kinds)
      expect(await pinVersion(pinFile(subjectOf(kind, "/assets")))).toBe(version);
  });

  test("keeps a main suffix that does not name the pinned commit", async () => {
    const pin = { ...pinFile(subjectOf("main", "/assets")), commit: "c".repeat(40) };
    expect(await pinVersion(pin)).toBe(`${version}-main.2936391fee47`);
  });
});

// Harnesses that work on published releases, whose tag is v<version>, and the few places that
// take the main suffix off themselves. Every other harness reads the version the runner passes.
const PUBLISHED_ONLY = new Set([
  "qa/cli/engine-alignment-rollback.py",
  "qa/cli/installer-journeys.py",
  "qa/coverage/release_pin.py",
  "qa/desktop/local-backup-history.py",
  "qa/desktop/nightly/ledger.py",
  "qa/exploratory/clipper-desktop-http-distribution/journey.mjs",
  "qa/exploratory/clipper-desktop-http-readback/journey.mjs",
  "qa/exploratory/clipper-hosted/journey.mjs",
  "qa/exploratory/cockpit-guide-copy-and-version/journey.mjs",
  "qa/exploratory/package-selection-contract/journey.mjs",
  "qa/exploratory/release-distribution-contract/journey.mjs",
  "qa/exploratory/subject-version.mjs",
  "qa/lib/staged_engine.py",
  "qa/release-pin.mjs",
  "qa/release.py",
]);

test("bug #1645: no other harness derives the version from the subject tag", async () => {
  const derived =
    /(?:release|tag|TAG)\)?(?:\.slice\(1\)|\.replace\(\/\^v\/|\.removeprefix\(["']v["']\)|#v\})|\?\? ''\)\.replace\(\/\^v\/|["']tag["']\]\.removeprefix/;
  // A version from the runner may fall back to the tag of a published release.
  const fallback = /QA_VERSION(?::-|["']\) or )|["']version["']\) or /;
  const found = new Set<string>();
  for await (const path of new Bun.Glob("qa/**/*.{mjs,ts,sh,py}").scan({ cwd: repo })) {
    if (path.includes("node_modules/") || /[._]test\.|\/test_/.test(path)) continue;
    const source = await readFile(join(repo, path), "utf8");
    if (source.split("\n").some((text) => derived.test(text) && !fallback.test(text)))
      found.add(path);
  }
  expect(
    [...found].filter((path) => !PUBLISHED_ONLY.has(path)).sort(),
    "Compare with QA_VERSION: subjectEngineVersion() in qa/exploratory/subject-version.mjs, or qa/lib/cli-subject-version.sh",
  ).toEqual([]);
});
