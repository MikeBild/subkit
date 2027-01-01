import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GithubClient, IssueRef } from "../../qa/runner/adapters/github.ts";
import type { SofakitClient } from "../../qa/runner/adapters/sofakit.ts";
import type { SuiteExecution } from "../../qa/runner/adapters/suite.ts";
import { type RunRequest, runSuites } from "../../qa/runner/app/run.ts";
import { parseCatalog } from "../../qa/runner/core/catalog.ts";
import { mainTag, validateSubject } from "../../qa/runner/core/subject.ts";

const catalog = parseCatalog({
  schemaVersion: 1,
  product: "MikeBild/subkit",
  suites: {
    api: {
      kind: "receipt",
      platform: "linux-x64",
      command: ["bash", "qa/api/run.sh"],
      budgetMinutes: 10,
      subjects: ["main", "release"],
      cases: ["create-key", "rename-key"],
    },
  },
  journeys: [
    {
      id: "create-key",
      surface: "http",
      status: "automated",
      suite: "api",
      criteria: ["Returns 201"],
    },
    { id: "rename-key", surface: "http", status: "automated", suite: "api", severity: "minor" },
  ],
});

const subject = validateSubject({
  kind: "main",
  tag: mainTag("14.5.0", "c".repeat(40)),
  version: "14.5.0",
  commit: "c".repeat(40),
  engineImage: "subkit-qa-subject:main",
  artifactSha256: "d".repeat(64),
  assetsDir: "/subject",
  assetDigests: {},
});

function fakeGithub(existing: IssueRef[] = []) {
  const issues = [...existing];
  const calls: string[] = [];
  const github: GithubClient = {
    async issueState() {
      return "open";
    },
    async issuesWithLabel() {
      calls.push("list");
      return issues;
    },
    async createIssue(_title, body, labels) {
      const number = 100 + issues.length;
      issues.push({ number, state: "open", body, labels });
      calls.push(`create ${number} ${labels.join(",")}`);
      return number;
    },
    async editIssueBody(number) {
      calls.push(`edit ${number}`);
    },
    async comment(number) {
      calls.push(`comment ${number}`);
    },
    async reopen(number) {
      calls.push(`reopen ${number}`);
    },
    async addLabels() {},
    async ensureLabels() {},
    async uploadEvidence(number, _name, kind) {
      calls.push(`upload ${number} ${kind}`);
      return {
        kind,
        url: `https://github.com/MikeBild/subkit/issues/${number}/artifacts/1`,
        sha256: "e".repeat(64),
      };
    },
  };
  return { github, calls, issues };
}

function fakeSofakit() {
  const calls: string[] = [];
  const sofakit: SofakitClient = {
    async openInitial() {
      calls.push("open");
      return { id: "f".repeat(64), receiptPath: "/verification/x/receipt", receiptToken: "t" };
    },
    async openRetest() {
      calls.push("retest");
      return { id: "f".repeat(64), receiptPath: "/verification/x/receipt", receiptToken: "t" };
    },
    async submitReceipt(_ticket, receipt) {
      calls.push(`receipt ${receipt.outcome} ${receipt.evidence.length}`);
      return receipt.outcome;
    },
    async handOffRegression(input) {
      calls.push(`handoff ${input.number}`);
    },
    async callTool() {
      return null;
    },
  };
  return { sofakit, calls };
}

async function failingExecution(failing: string[]): Promise<SuiteExecution> {
  const dir = await mkdtemp(join(tmpdir(), "journeys-app-"));
  await writeFile(join(dir, "spec-results.json"), "{}");
  await writeFile(join(dir, "create-key.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  const cases = ["create-key", "rename-key"].map((id) =>
    failing.includes(id)
      ? {
          id,
          status: "failed",
          steps: [{ status: "failed", expected: `${id} works`, actual: "HTTP 500" }],
        }
      : { id, status: "passed" },
  );
  return {
    run: {
      exitCode: 0,
      timedOut: false,
      receipt: { cases },
      cleanupVerified: true,
      evidenceComplete: true,
    },
    evidenceDir: dir,
    logPath: join(dir, "suite.log"),
  };
}

const request = (extra: Partial<RunRequest> = {}): RunRequest => ({
  repo: "MikeBild/subkit",
  catalog,
  catalogVersion: "v1",
  suites: ["api"],
  subject,
  subjectEnv: {},
  trigger: "nightly",
  occurrence: "nightly-2026-12-04-cccccccccccc",
  runnerRevision: "c".repeat(40),
  runUrl: "https://github.com/MikeBild/subkit/actions/runs/1",
  attemptId: "1-1",
  workDir: "/work",
  root: "/repo",
  platform: "linux-x64",
  ...extra,
});

for (const accepted of [false, true]) {
  test(`bug #1423: ${accepted ? "accepted" : "lost"} receipt preserves mixed outcomes and publication`, async () => {
    const gh = fakeGithub();
    const sk = fakeSofakit();
    const execution = await failingExecution(["create-key"]);
    const original = await readFile(join(execution.evidenceDir, "spec-results.json"), "utf8");
    try {
      const reports = await runSuites(request(), {
        github: gh.github,
        sofakit: {
          ...sk.sofakit,
          async submitReceipt(ticket, receipt) {
            const state = await sk.sofakit.submitReceipt(ticket, receipt);
            if (!accepted) throw new Error("synthetic ECONNRESET after submission");
            return state;
          },
        },
        log: () => {},
        execute: async () => execution,
      });
      const serialized = JSON.parse(JSON.stringify(reports));
      expect(serialized[0].cases).toEqual([
        {
          id: "create-key",
          status: "failed",
          issue: 100,
          publication: { status: "published", runUrl: request().runUrl },
        },
        { id: "rename-key", status: "passed" },
      ]);
      expect(serialized[0].outcome).toBe(accepted ? "regression" : "blocked");
      if (accepted) {
        expect(serialized[0].verification).toEqual({ id: "f".repeat(64), state: "regression" });
        expect(serialized[0].error).toBeUndefined();
      } else {
        expect(serialized[0].verification).toBeUndefined();
        expect(serialized[0].error).toContain("synthetic ECONNRESET");
        expect(serialized[0].reason).toMatch(/receipt/i);
      }
      expect(sk.calls).toEqual(
        accepted
          ? ["open", "receipt regression 3", "handoff 100"]
          : ["open", "receipt regression 3"],
      );
      expect(gh.calls.filter((call) => call.startsWith("create"))).toHaveLength(1);
      expect(gh.calls).toContain("edit 100");
      expect(await readFile(join(execution.evidenceDir, "spec-results.json"), "utf8")).toBe(
        original,
      );
    } finally {
      await rm(execution.evidenceDir, { recursive: true, force: true });
    }
  });
}

test("bug #1423: failure before evaluation stays blocked with no cases or receipt", async () => {
  const gh = fakeGithub();
  const sk = fakeSofakit();
  const reports = await runSuites(request(), {
    github: gh.github,
    sofakit: sk.sofakit,
    log: () => {},
    execute: async () => {
      throw new Error("execution unavailable");
    },
  });
  expect(reports[0]).toMatchObject({
    outcome: "blocked",
    cases: [],
    error: "execution unavailable",
  });
  expect(reports[0]?.verification).toBeUndefined();
  expect(sk.calls).toEqual(["open"]);
  expect(gh.calls).toEqual([]);
});

test("bug #1423: acknowledged cleanup failure retains passing cases without a submission error", async () => {
  const sk = fakeSofakit();
  const execution = await failingExecution([]);
  try {
    const reports = await runSuites(
      request({ only: ["rename-key"], retest: { number: 731, journey: "rename-key" } }),
      {
        github: null,
        sofakit: sk.sofakit,
        log: () => {},
        execute: async () => ({ ...execution, run: { ...execution.run, cleanupVerified: false } }),
      },
    );
    expect(reports[0]).toMatchObject({
      outcome: "blocked",
      reason: "The suite left resources behind",
      cases: [{ id: "rename-key", status: "passed" }],
      verification: { id: "f".repeat(64), state: "blocked" },
    });
    expect(reports[0]?.error).toBeUndefined();
    expect(sk.calls).toEqual(["retest", "receipt blocked 1"]);
  } finally {
    await rm(execution.evidenceDir, { recursive: true, force: true });
  }
});
