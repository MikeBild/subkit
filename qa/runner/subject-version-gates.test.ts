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
const otherVersion = "14.18.7";
/** Versions of another engine, most of which contain the expected one as a part. */
const wrongVersions = ["14.18.5", `${version}0`, `1${version}`, `${version}-main.2936391fee47`];

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function directory() {
  const root = await mkdtemp(join(tmpdir(), "version-gate-"));
  scratch.push(root);
  return root;
}

const subjectOf = (kind: Subject["kind"], assetsDir: string, tagged = version): Subject => {
  const commit = "2936391fee47".padEnd(40, "0");
  return {
    kind,
    tag: kind === "main" ? mainTag(tagged, commit) : `v${tagged}`,
    version,
    commit,
    engineImage: `fixture:${version}`,
    artifactSha256: "b".repeat(64),
    assetDigests: {},
    ...(kind === "main" ? { assetsDir } : {}),
  };
};

/** The environment the runner hands to a suite; the tag may name another version than the metadata. */
async function subjectEnv(kind: Subject["kind"], root: string, tagged = version) {
  await mkdir(join(root, "qa/coverage"), { recursive: true });
  for (const name of [
    "engine_linux_x64",
    "SHA256SUMS",
    "SHA256SUMS.sig",
    "subject-public-key.pem",
  ]) {
    await writeFile(join(root, name), "fixture");
  }
  const selected = await installSubject(
    root,
    subjectOf(kind, root, tagged),
    join(root, "subject.json"),
  );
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
const subjectVersion = /^(?:subject_)?version=|^python3 qa\/lib\/subject_version\.py/;
const cliGate = line(
  new RegExp(
    `${subjectVersion.source}|^(\\[\\[|test|bash) .*--version\\)|^cli_version=|^\\[\\[ \\$cli_version == `,
  ),
);
const engineGate = line(new RegExp(`${subjectVersion.source}|^\\[\\[ \\$engine_version == `));
const providerGate = (source: string) => [
  source.slice(
    source.indexOf("read -r release_tag release_version"),
    source.indexOf('export QA_RELEASE_TAG="$release_tag"'),
  ),
  ...cliGate(source),
];
/** Everything between the operator engine's readiness and the end of its /health check. */
const healthGate = (source: string) => {
  const check = source.indexOf("jq -e --arg version ");
  const ready = source.lastIndexOf('"$QA_BASE/ready" >/dev/null\n', check);
  return [
    `curl() { cat "$QA_RUNTIME/health.json"; }`,
    "start() {",
    source.slice(source.indexOf("\n", ready) + 1, source.indexOf("\n", check)),
    "}",
    "QA_BASE=http://engine.invalid",
    "start",
  ];
};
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
  ...["audit-incident", "recipes-hubspot", "recipes-stripe", "setup-pair-policy"].flatMap(
    (name): [string, (source: string) => string[]][] => [
      [`qa/exploratory/${name}/run.sh`, cliGate],
      [`qa/exploratory/${name}/run.sh`, engineGate],
    ],
  ),
  ["qa/exploratory/branding/run.sh", cliGate],
  ["qa/exploratory/recipes-communications/run.sh", cliGate],
  ["qa/airtable/run.sh", providerGate],
  ["qa/intercom/run.sh", providerGate],
  ["qa/notion/run.sh", providerGate],
  ["qa/twilio/run.sh", providerGate],
  ["qa/cloud/operator-managed.sh", healthGate],
  ["qa/exploratory/clipper-nightly/run.sh", clipperGate],
];
/** Wrappers of published releases; they compare with the version of the release pin. */
const pinnedWrappers = [
  "approval-restart",
  "direct-skill-library",
  "inbound-webhooks",
  "intake-skill-replacement",
  "integration-fixtures-package19",
  "knowledge-corrections",
  "mcp-published-workflow",
  "workflow-version-rollback",
].map((name) => `qa/exploratory/${name}/run.sh`);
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
  tagged = version,
  overrides: Record<string, string> = {},
) {
  const root = await directory();
  const env = await subjectEnv(kind, root, tagged);
  await fakeCli(join(root, "subkit"), reported);
  await fakeCli(join(root, "subkit-linux-x64"), reported);
  await writeFile(join(root, "health.json"), JSON.stringify({ version: reported }));
  const lines = gate(await readFile(join(repo, script), "utf8"));
  expect(lines.length).toBeGreaterThan(0);
  const body = [
    "set -euo pipefail",
    "fail() { exit 1; }",
    `engine_version="${reported}"`,
    "label=gate",
    ...lines,
  ];
  const child = Bun.spawn(["bash", "-c", body.join("\n")], {
    cwd: repo,
    env: {
      ...env,
      ...overrides,
      QA_PIN_VERSION: version,
      output: root,
      run_dir: root,
      SUBKIT_CLI: join(root, "subkit"),
      QA_CLI: join(root, "subkit"),
      QA_RELEASE_CLI: join(root, "subkit"),
    },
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
        for (const reported of [...wrongVersions, ""])
          expect(await gateExit(script, gate, kind, reported), reported).not.toBe(0);
      });

      test(`${script} ${gateNames.get(gate)} gate refuses a ${kind} tag that contradicts the version`, async () => {
        // The lookup fails and prints nothing, so an empty version must not count as equal.
        for (const reported of [version, otherVersion, ""])
          expect(
            await gateExit(script, gate, kind, reported, otherVersion),
            `reported "${reported}"`,
          ).not.toBe(0);
      });
    }
  }

  for (const name of ["branding", "recipes-communications"]) {
    test(`qa/exploratory/${name}/run.sh CLI gate refuses metadata that names no version`, async () => {
      const overrides = { QA_RELEASE: JSON.stringify({ tag: `v${version}` }) };
      // jq prints null for the missing version and fails.
      for (const reported of ["null", "", version])
        expect(
          await gateExit(
            `qa/exploratory/${name}/run.sh`,
            cliGate,
            "release",
            reported,
            version,
            overrides,
          ),
          `reported "${reported}"`,
        ).not.toBe(0);
    });
  }

  test("qa/cloud/operator-managed.sh /health gate refuses an empty expected version", async () => {
    const script = "qa/cloud/operator-managed.sh";
    const overrides = { QA_RELEASE_TAG: "v", QA_RELEASE: '{"tag":"v"}', QA_VERSION: "" };
    expect(await gateExit(script, healthGate, "release", "", version, overrides)).not.toBe(0);
  });

  for (const script of pinnedWrappers) {
    test(`${script} engine gate accepts only the pinned version`, async () => {
      expect(await gateExit(script, engineGate, "release", version)).toBe(0);
      for (const reported of wrongVersions)
        expect(await gateExit(script, engineGate, "release", reported), reported).not.toBe(0);
    });
  }

  test("no wrapper accepts a version that only contains the expected one", async () => {
    const partial = /(?:==?|!=) *\*"?\$\{?\w*(?:version|tag)/i;
    const found: string[] = [];
    for await (const path of new Bun.Glob("qa/**/*.sh").scan({ cwd: repo })) {
      if (path.includes("node_modules/")) continue;
      const source = await readFile(join(repo, path), "utf8");
      if (source.split("\n").some((text) => partial.test(text))) found.push(path);
    }
    expect(
      found.sort(),
      'A longer version contains the expected one. Compare exactly: [[ $engine_version == "$version" ]]',
    ).toEqual([]);
  });

  test("no wrapper looks the version up inside the argument of another command", async () => {
    const lookup = /\$\((?:python3 .*subject_version\.py|jq -\w+ .*\.version\b)/;
    const found: string[] = [];
    for await (const path of new Bun.Glob("qa/**/*.sh").scan({ cwd: repo })) {
      if (path.includes("node_modules/")) continue;
      const source = await readFile(join(repo, path), "utf8");
      for (const text of source.split("\n"))
        if (lookup.test(text) && !/^\s*\w+=\$\(/.test(text)) found.push(`${path}: ${text.trim()}`);
    }
    expect(
      found.sort(),
      "Bash drops the exit code of a lookup inside an argument. Assign it on a line of its own: version=$(...)",
    ).toEqual([]);
  });
});

/** Runs a journey against an engine that reports this version and returns the paths it called. */
async function run(command: string[], kind: Subject["kind"], reported: string, tagged = version) {
  const root = await directory();
  const env = await subjectEnv(kind, root, tagged);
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

    test(`the CLI and Python journeys refuse a ${kind} tag that contradicts the version`, async () => {
      const refused = (command: string[]) => run(command, kind, version, otherVersion);
      const support = await refused(["python3", "qa/exploratory/cli-support/journey.py"]);
      expect(support.calls).not.toContain("--help");
      const profiles = await refused([
        "python3",
        "qa/exploratory/cli-profile-workspaces/journey.py",
      ]);
      expect(profiles.paths).not.toContain("/v1/bootstrap/complete");
      const admin = await refused(["node", "qa/exploratory/cli-admin/journey.mjs"]);
      expect(admin.paths.filter((path) => path !== "/v1/bootstrap/complete")).toEqual([]);
      const intake = await refused(["node", "qa/exploratory/intake-cli-recovery/journey.mjs"]);
      expect(intake.paths).toEqual([]);
    });
  }
});

describe("bug #1645: qa/lib/subject_version.py", () => {
  const main = `v${version}-main.2936391fee47`;
  const resolve = async (env: Record<string, string>) => {
    const child = Bun.spawn(["python3", "qa/lib/subject_version.py"], {
      cwd: repo,
      env: { PATH: process.env.PATH ?? "", ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, error] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return (await child.exited) === 0 ? out.trim() : error.trim();
  };

  test("prints the version named next to a release tag or a main tag", async () => {
    for (const tag of [`v${version}`, main]) {
      expect(await resolve({ QA_RELEASE_TAG: tag, QA_VERSION: version })).toBe(version);
      expect(await resolve({ QA_RELEASE: JSON.stringify({ tag, version }) })).toBe(version);
    }
  });

  test("reads only a published release without version metadata from its tag", async () => {
    expect(await resolve({ QA_RELEASE_TAG: "v12.1.6", QA_RELEASE: "" })).toBe("12.1.6");
    expect(await resolve({ QA_RELEASE_TAG: main })).toContain("names no engine version");
    expect(await resolve({ QA_VERSION: version })).toContain("names no tag");
  });

  test("refuses a tag that does not belong to the version", async () => {
    for (const tag of [
      "v14.18.7",
      "v14.18.7-main.2936391fee47",
      `v${version}0`,
      `v${version}-main.2936391`,
      `v${version}-main.not-a-commit`,
      `v${version}-rc.1`,
      version,
    ]) {
      expect(await resolve({ QA_RELEASE_TAG: tag, QA_VERSION: version })).toContain(
        "does not match",
      );
    }
  });

  test("refuses metadata that disagrees with the environment", async () => {
    const env = { QA_RELEASE_TAG: `v${version}`, QA_VERSION: version };
    for (const release of [{ tag: "v14.18.7" }, { version: "14.18.7" }]) {
      expect(await resolve({ ...env, QA_RELEASE: JSON.stringify(release) })).toContain("disagree");
    }
  });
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
  "qa/lib/subject_version.py",
  "qa/release-pin.mjs",
  "qa/release.py",
]);

test("bug #1645: no other harness derives the version from the subject tag", async () => {
  const derived =
    /(?:release|tag|TAG)\)?(?:\.slice\(1\)|\.replace\(\/\^v\/|\.removeprefix\(["']v["']\)|#v\})|\?\? ''\)\.replace\(\/\^v\/|["']tag["']\]\.removeprefix/;
  const found = new Set<string>();
  for await (const path of new Bun.Glob("qa/**/*.{mjs,ts,sh,py}").scan({ cwd: repo })) {
    if (path.includes("node_modules/") || /[._]test\.|\/test_/.test(path)) continue;
    const source = await readFile(join(repo, path), "utf8");
    if (source.split("\n").some((text) => derived.test(text))) found.add(path);
  }
  expect(
    [...found].filter((path) => !PUBLISHED_ONLY.has(path)).sort(),
    "A tag and QA_VERSION may disagree. Use subjectEngineVersion() in qa/exploratory/subject-version.mjs or qa/lib/subject_version.py",
  ).toEqual([]);
});
