import { describe, expect, test } from "bun:test";
import { type Catalog, parseCatalog } from "./catalog.ts";
import { jobDatabaseUrl, prependPath } from "./environment.ts";
import { selectEvidence } from "./evidence.ts";
import {
  nextSpecNumber,
  pickJourneys,
  renderSpec,
  requestSummary,
  specPath,
  withoutPassCondition,
} from "./grow.ts";
import { assessSuite, observedText } from "./outcome.ts";
import { profileFor, selectSuites, shard } from "./plan.ts";
import {
  containsSecret,
  diagnosticTail,
  issueBody,
  labelsFor,
  markerOf,
  publicProblem,
} from "./publication.ts";
import { renderSpecs } from "./specs.ts";
import { mainTag, occurrenceOf, pinFile, type Subject, validateSubject } from "./subject.ts";
import { teardownClean } from "./teardown.ts";

const suite = (cases: string[], extra: Partial<Catalog["suites"][string]> = {}) => ({
  kind: "receipt" as const,
  platform: "linux-x64" as const,
  command: ["bash", "qa/x/run.sh"],
  budgetMinutes: 10,
  subjects: ["main", "release"] as ("main" | "release")[],
  cases,
  ...extra,
});

const catalog: Catalog = parseCatalog({
  schemaVersion: 1,
  product: "MikeBild/subkit",
  suites: {
    "http-a": suite(["a-one", "a-two"]),
    "http-b": suite(["b-one"], { budgetMinutes: 30 }),
    desktop: suite(["d-one"], { kind: "desktop", platform: "macos-arm64", subjects: ["release"] }),
  },
  journeys: [
    {
      id: "a-one",
      surface: "http",
      status: "automated",
      suite: "http-a",
      expected: "Returns 409",
      criteria: ["Returns 409"],
    },
    { id: "a-two", surface: "http", status: "automated", suite: "http-a" },
    { id: "b-one", surface: "mcp", status: "known-failing", suite: "http-b", issue: 1 },
    { id: "d-one", surface: "desktop", status: "automated", suite: "desktop" },
    { id: "s-one", surface: "cli", status: "spec-only", criteria: ["Shows the version"] },
    {
      id: "s-two",
      surface: "cockpit",
      status: "spec-only",
      criteria: ["The list shows the entry"],
    },
    {
      id: "s-three",
      surface: "cockpit",
      status: "spec-only",
      criteria: ["The list shows the entry"],
    },
  ],
});

const subject: Subject = validateSubject({
  kind: "main",
  tag: mainTag("14.5.0", "a".repeat(40)),
  version: "14.5.0",
  commit: "a".repeat(40),
  engineImage: "subkit-qa-subject:main",
  artifactSha256: "b".repeat(64),
  assetsDir: "/tmp/subject",
  assetDigests: {},
});

describe("catalog", () => {
  test("rejects a runnable journey without suite", () => {
    expect(() =>
      parseCatalog({
        schemaVersion: 1,
        product: "x",
        suites: {},
        journeys: [{ id: "x", surface: "http", status: "automated" }],
      }),
    ).toThrow("needs an existing suite");
  });
  test("rejects duplicates and unknown surfaces", () => {
    const base = { schemaVersion: 1, product: "x", suites: {} };
    expect(() =>
      parseCatalog({ ...base, journeys: [{ id: "x", surface: "web", status: "spec-only" }] }),
    ).toThrow("surface");
    expect(() =>
      parseCatalog({
        ...base,
        journeys: [
          { id: "x", surface: "cli", status: "spec-only" },
          { id: "x", surface: "cli", status: "spec-only" },
        ],
      }),
    ).toThrow("duplicate");
  });
});

describe("subject", () => {
  test("main tags stay SemVer and carry the commit", () => {
    expect(subject.tag).toBe("v14.5.0-main.aaaaaaaaaaaa");
    expect(pinFile(subject)).toMatchObject({
      tag: subject.tag,
      commit: subject.commit,
      subject: "main",
    });
  });
  test("bug #1645: refuses a tag that contradicts the version or the commit", () => {
    const release: Subject = { ...subject, kind: "release", tag: "v14.5.0" };
    expect(validateSubject(release)).toEqual(release);
    for (const tag of ["v14.5.1", "v14.5.0-rc.1", subject.tag])
      expect(() => validateSubject({ ...release, tag })).toThrow("does not match");
    for (const tag of ["v14.5.0", "v14.5.1-main.aaaaaaaaaaaa", "v14.5.0-main.bbbbbbbbbbbb"])
      expect(() => validateSubject({ ...subject, tag })).toThrow("does not match");
  });
  test.each(["main", "release"] as const)("exports the binary version for a %s pin", (kind) => {
    const target = {
      ...subject,
      publishedAt: "2026-12-01T12:00:00Z",
      kind,
      tag: kind === "main" ? subject.tag : "v14.5.0",
    };
    const env = Bun.spawnSync(
      [
        "python3",
        "-c",
        [
          "import json, runpy, sys",
          "module = runpy.run_path('qa/coverage/release_pin.py')",
          "print('\\n'.join(module['env_lines'](json.load(sys.stdin))))",
        ].join("\n"),
      ],
      { stdin: Buffer.from(JSON.stringify(pinFile(target))) },
    );
    expect(env.exitCode, env.stderr.toString()).toBe(0);
    const lines = env.stdout.toString().split("\n");
    expect(lines).toContain(`export QA_PIN_VERSION='${target.version}'`);
    expect(lines).toContain(`export QA_PIN_TAG='${target.tag}'`);
    expect(lines).toContain(`export QA_PIN_COMMIT='${target.commit}'`);
  });
  test("occurrences are stable per night and release", () => {
    const at = new Date("2026-12-04T21:00:00Z");
    expect(occurrenceOf("nightly", subject, at)).toBe("nightly-2026-12-04-aaaaaaaaaaaa");
    expect(occurrenceOf("release", { ...subject, kind: "release", tag: "v14.5.0" }, at)).toBe(
      "release-v14.5.0",
    );
  });
});

describe("plan", () => {
  test("selects suites by platform and subject, retests first", () => {
    const planned = selectSuites(catalog, {
      platform: "linux-x64",
      subject,
      retestFirst: new Set(["b-one"]),
    });
    expect(planned.map((entry) => entry.name)).toEqual(["http-b", "http-a"]);
    expect(selectSuites(catalog, { platform: "macos-arm64", subject })).toEqual([]);
  });
  test("only accepts journey ids and suite names", () => {
    expect(
      selectSuites(catalog, { platform: "linux-x64", subject, only: ["a-two"] }).map((e) => e.name),
    ).toEqual(["http-a"]);
  });
  test("shards balance budget", () => {
    const planned = selectSuites(catalog, { platform: "linux-x64", subject });
    expect(shard(planned, 2)).toEqual([["http-b"], ["http-a"]]);
    expect(shard(planned, 8)).toHaveLength(2);
  });
  test("profiles declare one journey per suite", () => {
    const profile = profileFor("MikeBild/subkit", "http-a", catalog.suites["http-a"]!, "v1");
    expect(profile.journeys).toHaveLength(1);
    expect(profile.journeys[0]).toMatchObject({
      id: "http-a",
      platform: "linux-x64",
      budgetMinutes: 10,
    });
  });
});

describe("outcome", () => {
  const http = catalog.suites["http-a"]!;
  const run = (receipt: unknown, extra = {}) => ({
    exitCode: 0,
    timedOut: false,
    receipt,
    cleanupVerified: true,
    ...extra,
  });
  test("a failed case is a regression with its step text", () => {
    const result = assessSuite(
      http,
      run({
        cases: [
          {
            id: "a-one",
            status: "failed",
            steps: [
              {
                id: "s",
                status: "failed",
                expected: "409",
                actual: { http: 200 },
                evidence: "a-one.png",
              },
            ],
          },
          { id: "a-two", status: "passed", steps: [] },
        ],
      }),
    );
    expect(result.outcome).toBe("regression");
    expect(result.cases[0]).toMatchObject({
      id: "a-one",
      status: "failed",
      expected: "409",
      actual: '{"http":200}',
      evidence: ["a-one.png"],
    });
    expect(observedText(result)).toContain("failed: a-one");
  });
  test("missing receipts block and missing cases are inconclusive", () => {
    expect(assessSuite(http, run(null, { exitCode: 2 })).outcome).toBe("blocked");
    const partial = assessSuite(http, run({ cases: [{ id: "a-one", status: "passed" }] }));
    expect(partial.outcome).toBe("inconclusive");
  });
  test("all passed with cleanup is passed; leftovers block", () => {
    const receipt = {
      cases: [
        { id: "a-one", status: "passed" },
        { id: "a-two", status: "passed" },
      ],
    };
    expect(assessSuite(http, run(receipt)).outcome).toBe("passed");
    expect(assessSuite(http, run(receipt, { cleanupVerified: false })).outcome).toBe("blocked");
  });
  test.each([
    { missing: [], unexpected: [], reason: "The launcher receipt has no decisive verdict" },
    { missing: ["request"], unexpected: [], reason: "The suite could not verify its engine log" },
    { missing: [], unexpected: ["request"], reason: "The suite could not verify its engine log" },
  ])(
    "diagnoses an inconclusive launcher receipt with $missing missing and $unexpected unexpected entries",
    ({ missing, unexpected, reason }) => {
      const result = assessSuite(
        { ...http, kind: "launcher" },
        run({
          status: "inconclusive",
          engine_log_missing: missing,
          engine_log_unexpected: unexpected,
          attempts: [
            { id: "a-one", status: "passed" },
            { id: "a-two", status: "failed" },
          ],
        }),
      );
      expect(result.reason).toBe(reason);
      expect(result.outcome).toBe("inconclusive");
      expect(result.cases.map((row) => row.status)).toEqual(["inconclusive", "inconclusive"]);
    },
  );
  test("unverified launcher verdicts are inconclusive", () => {
    const launcher = { ...http, kind: "launcher" as const };
    const receipt = {
      status: "passed",
      engine_log_missing: ["x"],
      attempts: [
        { id: "a-one", status: "passed" },
        { id: "a-two", status: "passed" },
      ],
    };
    expect(assessSuite(launcher, run(receipt)).outcome).toBe("inconclusive");
  });
});

describe("publication", () => {
  const verdict = {
    id: "a-one",
    status: "failed" as const,
    expected: "Returns 409",
    actual: "Returned 200",
    evidence: [],
  };
  const finding = {
    journey: catalog.journeys[0]!,
    verdict,
    suite: "http-a",
    subject,
    runUrl: "https://github.com/MikeBild/subkit/actions/runs/1",
    severity: "major" as const,
  };
  test("markers ignore volatile numbers but follow the expectation", async () => {
    const first = await markerOf("a-one", { ...verdict, expected: "Returns 409 after 2 tries" });
    expect(await markerOf("a-one", { ...verdict, expected: "Returns 409 after 3 tries" })).toBe(
      first,
    );
    expect(await markerOf("a-one", { ...verdict, expected: "Refuses the request" })).not.toBe(
      first,
    );
    expect(await markerOf("a-two", { ...verdict, expected: "Returns 409 after 2 tries" })).not.toBe(
      first,
    );
  });
  test("issue bodies are public-safe and complete", async () => {
    const body = issueBody(finding, await markerOf("a-one", verdict), {
      failed: [],
      kept: [],
      withheld: [],
      attached: [
        {
          kind: "screenshot",
          url: "https://github.com/user-attachments/assets/abc-123",
          sha256: "c".repeat(64),
        },
        {
          kind: "runtime_log",
          url: "https://api.github.com/repos/MikeBild/subkit/issues/5/artifacts/7",
          sha256: "d".repeat(64),
        },
      ],
    });
    expect(publicProblem(body)).toBeNull();
    for (const part of [
      "## Acceptance criteria",
      "1. Returns 409",
      "Returned 200",
      "bun qa/runner/cli.ts run --target main=",
      "Runtime log: [open]",
      "CLI trace: not captured",
    ])
      expect(body).toContain(part);
    expect(labelsFor(finding)).toEqual(["bug", "found-by-qa", "severity:major", "surface:http"]);
  });
  test("secrets, private references and foreign links are refused", () => {
    expect(containsSecret("token=ghp_abcdefghijklmnopqrstuvwxyz")).toBe(true);
    expect(publicProblem("see /Users/someone/run.log")).toBe("private reference");
    expect(publicProblem("see https://github.com/MikeBild/subkit-qa/blob/main/x")).toBe(
      "private reference",
    );
    expect(publicProblem("see https://example.com/x")).toContain("unapproved link");
    expect(publicProblem("<img src=x>")).toBe("raw HTML");
  });
});

describe("evidence", () => {
  test("prefers declared and case files, one per kind, two screenshots", () => {
    const files = [
      { path: "engine.jsonl", size: 10 },
      { path: "a-one/screen-1.png", size: 5 },
      { path: "other.png", size: 1 },
      { path: "a-one/screen-2.png", size: 5 },
      { path: "a-one/screen-3.png", size: 5 },
      { path: "cli-runtime.jsonl", size: 3 },
      { path: "http-trace.jsonl", size: 3 },
      { path: "huge.log", size: 30 * 1024 * 1024 },
    ];
    const picked = selectEvidence(files, "a-one", ["declared.png"]);
    expect(
      picked.filter((entry) => entry.kind === "screenshot").map((entry) => entry.path),
    ).toEqual(["a-one/screen-1.png", "a-one/screen-2.png"]);
    expect(picked.map((entry) => entry.kind)).toEqual([
      "screenshot",
      "screenshot",
      "runtime_log",
      "cli_trace",
      "http_trace",
    ]);
  });
});

describe("specs", () => {
  test("renders one file per journey and an index per surface", () => {
    const files = renderSpecs(catalog);
    expect(files.has("cockpit/README.md")).toBe(true);
    expect(files.has("cockpit/s-two.md")).toBe(true);
    expect(files.get("http/a-one.md")).toContain("# a-one");
    expect(files.get("http/a-one.md")).toContain("1. Returns 409");
    expect(files.get("http/README.md")).toContain("| [a-one](a-one.md) |");
    expect(files.get("README.md")).toContain("| [CLI](cli/README.md) | 1 | 0 | 1 |");
  });
});

describe("grow", () => {
  test("rotates across surfaces and skips claimed journeys", () => {
    const batches = pickJourneys(catalog, {
      total: 2,
      perSpec: 5,
      nextNumber: 7,
      claimed: new Set(["s-one"]),
    });
    expect(batches).toEqual([
      { id: "QA-7", surface: "cockpit", journeys: [catalog.journeys[5]!, catalog.journeys[6]!] },
    ]);
  });
  test("leaves out journeys whose criteria only repeat the goal", () => {
    const journey = (id: string, extra: object) =>
      ({ id, surface: "cli", status: "spec-only", goal: "Reopen the report", ...extra }) as const;
    const goalOnly = journey("goal-only", { criteria: ["Reopen  the report"] });
    const verifiable = journey("verifiable", { criteria: ["The report has 96 bytes"] });
    const expected = journey("expected", { expected: "Returns 409" });
    const mixed = { ...catalog, journeys: [goalOnly, verifiable, expected] };
    const request = { total: 9, perSpec: 9, nextNumber: 1, claimed: new Set<string>() };
    expect(pickJourneys(mixed, request)[0]!.journeys.map((j) => j.id)).toEqual([
      "verifiable",
      "expected",
    ]);
    expect(withoutPassCondition(mixed).map((j) => j.id)).toEqual(["goal-only"]);
  });
  test("renders a spec and a factory issue that names it", () => {
    const [batch] = pickJourneys(catalog, {
      total: 1,
      perSpec: 5,
      nextNumber: 3,
      claimed: new Set(),
    });
    expect(specPath(batch!)).toBe("features/QA-3-automate-cli-journeys/spec.md");
    expect(renderSpec(batch!)).toContain("- AC-1: `s-one`");
    expect(requestSummary(batch!)).toContain("`s-one`");
    expect(requestSummary(batch!)).not.toContain("Spec:");
    expect(nextSpecNumber(["features/QA-2-a/spec.md", "features/QA-11-b/spec.md"])).toBe(12);
  });
});

describe("redaction", () => {
  test("strips runtime paths, tokens, markup and foreign links but keeps the meaning", async () => {
    const { redact, publicProblem: problem } = await import("./publication.ts");
    const text = redact(
      "POST http://127.0.0.1:3000/api failed at /tmp/qa.x/run.log with token=ghp_abcdefghijklmnopqrstuvwxyz <b> see https://example.com/doc",
    )!;
    expect(text).toBe(
      "POST local engine/api failed at ‹runtime path› with ‹redacted› ‹b› see example.com/doc",
    );
    expect(problem(text)).toBeNull();
  });
});

describe("diagnostics", () => {
  test("keeps the redacted tail of a suite log and drops secret lines", () => {
    const log = [
      ...Array.from({ length: 50 }, (_, index) => `line ${index}`),
      "token ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "open /Users/mike/Projects/subkit/qa/run.sh failed",
      "",
    ].join("\n");
    expect(diagnosticTail(log, 5).split("\n")).toEqual([
      "line 46",
      "line 47",
      "line 48",
      "line 49",
      "open ‹runtime path› failed",
    ]);
  });
});

describe("environment without Docker", () => {
  test("points journeys at their own database on the job's loopback PostgreSQL", () => {
    expect(
      jobDatabaseUrl(
        "postgres://factory:factory@127.0.0.1:5432/factory?sslmode=disable",
        "journeys",
      ),
    ).toBe("postgres://factory:factory@127.0.0.1:5432/journeys?sslmode=disable");
  });

  test("leaves a remote or missing database alone", () => {
    expect(jobDatabaseUrl("postgres://u:p@db.example.com:5432/app", "journeys")).toBeNull();
    expect(jobDatabaseUrl("mysql://u:p@127.0.0.1/app", "journeys")).toBeNull();
    expect(jobDatabaseUrl(undefined, "journeys")).toBeNull();
    expect(jobDatabaseUrl("not a url", "journeys")).toBeNull();
  });

  test("puts the shim directory first on PATH", () => {
    expect(prependPath("/shims", "/usr/bin:/bin")).toBe("/shims:/usr/bin:/bin");
    expect(prependPath("/shims", undefined)).toBe("/shims");
  });

  test("the docker shim marks the journey as blocked by its environment", () => {
    const shim = Bun.spawnSync(["bash", "qa/runner/shims/no-docker/docker", "compose", "up"], {
      cwd: `${import.meta.dir}/../../..`,
    });
    expect(shim.exitCode).toBe(77);
    expect(shim.stderr.toString()).toContain("needs a runner with Docker");
  });
});

describe("teardown", () => {
  test("accepts a removed Compose project", () => {
    expect(teardownClean({ compose_down_exit: 0, remaining_project_resources: 0 })).toBe(true);
    expect(teardownClean({ compose_down_exit: 1, remaining_project_resources: 0 })).toBe(false);
    expect(teardownClean({ compose_down_exit: 0, remaining_project_resources: 2 })).toBe(false);
  });

  test("accepts an emptied external database", () => {
    expect(teardownClean({ database: "external", remaining_relations: 0 })).toBe(true);
    expect(teardownClean({ database: "external", remaining_relations: 4 })).toBe(false);
  });

  test("accepts a run that never started a database", () => {
    expect(teardownClean({ database_started: false })).toBe(true);
    expect(teardownClean({})).toBe(false);
  });
});
