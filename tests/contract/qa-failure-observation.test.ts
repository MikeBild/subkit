import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GithubClient } from "../../qa/runner/adapters/github.ts";
import { runSuites } from "../../qa/runner/app/run.ts";
import { parseCatalog } from "../../qa/runner/core/catalog.ts";
import { markerOf, publicProblem } from "../../qa/runner/core/publication.ts";

const id = "recorded-failure";
const catalog = parseCatalog({
  schemaVersion: 1,
  product: "MikeBild/subkit",
  suites: {
    synthetic: {
      kind: "launcher",
      platform: "linux-x64",
      command: ["true"],
      budgetMinutes: 1,
      subjects: ["release"],
      cases: [id],
    },
  },
  journeys: [{ id, surface: "cockpit", status: "automated", suite: "synthetic" }],
});
const evidenceUrl = "https://github.com/user-attachments/assets/synthetic-evidence";

async function report(row: Record<string, unknown>, verified = true) {
  const dir = await mkdtemp(join(tmpdir(), "qa-observation-"));
  const receipt = {
    status: "failed",
    engine_log_missing: verified ? [] : ["missing observation"],
    engine_log_unexpected: [],
    attempts: [{ id, status: "failed", evidence: ["observation.png"], ...row }],
  };
  const original = JSON.stringify(receipt);
  const screenshot = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const comments: { number: number; body: string }[] = [];
  const logs: string[] = [];
  const uploads: Uint8Array[] = [];
  const marker = await markerOf(id, { id, status: "failed", evidence: [] });
  const unexpected = async () => {
    throw new Error("Existing issue must only receive a comment");
  };
  const github: GithubClient = {
    issuesWithLabel: async () => [
      { number: 1028, state: "open", body: marker, labels: ["found-by-qa"] },
    ],
    issueState: unexpected,
    createIssue: unexpected,
    editIssueBody: unexpected,
    reopen: unexpected,
    addLabels: unexpected,
    ensureLabels: unexpected,
    comment: async (number, body) => {
      comments.push({ number, body });
    },
    uploadEvidence: async (number, _name, kind, path) => {
      expect(number).toBe(1028);
      uploads.push(await readFile(path));
      return { kind, url: evidenceUrl, sha256: "e".repeat(64) };
    },
  };
  try {
    await writeFile(join(dir, "observation.png"), screenshot);
    const reports = await runSuites(
      {
        repo: "MikeBild/subkit",
        catalog,
        catalogVersion: "v1",
        suites: ["synthetic"],
        subject: {
          kind: "release",
          tag: "v14.11.4",
          version: "14.11.4",
          commit: "c".repeat(40),
          engineImage: "synthetic",
          artifactSha256: "d".repeat(64),
          assetDigests: {},
        },
        subjectEnv: {},
        trigger: "release",
        occurrence: "release-v14.11.4",
        runnerRevision: "c".repeat(40),
        runUrl: "https://github.com/MikeBild/subkit/actions/runs/1",
        attemptId: "1-1",
        workDir: dir,
        root: process.cwd(),
        platform: "linux-x64",
      },
      {
        github,
        sofakit: null,
        log: (line) => {
          logs.push(line);
        },
        execute: async () => ({
          run: {
            exitCode: 0,
            timedOut: false,
            receipt,
            cleanupVerified: true,
            evidenceComplete: true,
          },
          evidenceDir: dir,
          logPath: join(dir, "suite.log"),
        }),
      },
    );
    expect(JSON.stringify(receipt)).toBe(original);
    expect(new Uint8Array(await readFile(join(dir, "observation.png")))).toEqual(screenshot);
    for (const upload of uploads) expect(new Uint8Array(upload)).toEqual(screenshot);
    expect(reports[0]?.outcome).toBe(verified ? "regression" : "inconclusive");
    expect(reports[0]?.cases[0]?.status).toBe(verified ? "failed" : "inconclusive");
    return { comments, logs, reports, uploads };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const observations: { name: string; row: Record<string, unknown>; expected: string }[] = [
  {
    name: "nested string",
    row: { deviation: { actual: "Recorded failure detail" } },
    expected: "Recorded failure detail",
  },
  { name: "nested zero", row: { deviation: { actual: 0 } }, expected: "0" },
  { name: "nested false", row: { deviation: { actual: false } }, expected: "false" },
  ...["actual", "reason", "message", "error"].map((field) => ({
    name: `${field} precedes nested`,
    row: { [field]: "Top-level observation", deviation: { actual: "Nested conflict" } },
    expected: "Top-level observation",
  })),
  {
    name: "failed step precedes top-level",
    row: {
      steps: [{ status: "failed", actual: "Step observation" }],
      actual: "Top-level conflict",
      deviation: { actual: "Nested conflict" },
    },
    expected: "Step observation",
  },
  {
    name: "empty top-level keeps precedence",
    row: { actual: "", deviation: { actual: "Nested conflict" } },
    expected: "No new message",
  },
  ...[
    undefined,
    null,
    "malformed",
    [],
    4,
    {},
    { actual: null },
    { actual: "  " },
    { actual: {} },
    { actual: ["not scalar"] },
  ].map((deviation, index) => ({
    name: `missing or malformed ${index}`,
    row: { deviation },
    expected: "No new message",
  })),
];

for (const { name, row, expected } of observations) {
  test(`bug #1409: existing-issue comment preserves observation: ${name}`, async () => {
    const result = await report(row);
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0]?.number).toBe(1028);
    expect(result.comments[0]?.body).toContain(`> ${expected}\n`);
    expect(result.comments[0]?.body).toContain(evidenceUrl);
    expect(result.comments[0]?.body).not.toContain("Nested conflict");
    expect(result.uploads).toHaveLength(1);
    expect(result.reports[0]?.cases[0]?.issue).toBe(1028);
  });
}

test("bug #1409: nested observation passes through redaction before commenting", async () => {
  const result = await report({
    deviation: { actual: "Failed token=synthetic-secret-value at /tmp/private/run <b>details</b>" },
  });
  expect(result.comments).toHaveLength(1);
  const body = result.comments[0]!.body;
  expect(body).toContain("Failed ‹redacted› at ‹runtime path› ‹b›details‹/b›");
  expect(body).not.toContain("synthetic-secret-value");
  expect(publicProblem(body)).toBeNull();
});

test("bug #1409: publication check still refuses an unsafe nested observation", async () => {
  const result = await report({ deviation: { actual: "See file://private-evidence" } });
  expect(result.comments).toEqual([]);
  expect(result.logs.join("\n")).toContain("Refusing to publish a comment: private reference");
});

test("bug #1409: nested observation cannot turn unverified receipt into a published failure", async () => {
  const result = await report({ deviation: { actual: "Recorded failure detail" } }, false);
  expect(result.comments).toEqual([]);
  expect(result.uploads).toEqual([]);
});
