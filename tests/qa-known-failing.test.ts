import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GithubClient, githubClient, type IssueRef } from "../qa/runner/adapters/github.ts";
import type { SofakitClient } from "../qa/runner/adapters/sofakit.ts";
import { type RunRequest, runSuites } from "../qa/runner/app/run.ts";
import { type Journey, parseCatalog } from "../qa/runner/core/catalog.ts";
import { renderSpec } from "../qa/runner/core/grow.ts";
import { mainTag, validateSubject } from "../qa/runner/core/subject.ts";

const TRACKING = 1793;
const NEW_ISSUE = 1808;
const runUrl = "https://github.com/MikeBild/subkit/actions/runs/53037591926";

const catalogWith = (journey: Record<string, unknown>) =>
  parseCatalog({
    schemaVersion: 1,
    product: "MikeBild/subkit",
    suites: {
      api: {
        kind: "receipt",
        platform: "linux-x64",
        command: ["true"],
        budgetMinutes: 1,
        subjects: ["main"],
        cases: ["create-key"],
      },
    },
    journeys: [
      {
        id: "create-key",
        surface: "http",
        suite: "api",
        criteria: ["Returns 201"],
        reason: "Product defect on main: answers 500",
        ...journey,
      },
    ],
  });

const folders: string[] = [];
const folder = async () => {
  const dir = await mkdtemp(join(tmpdir(), "known-failing-"));
  folders.push(dir);
  return dir;
};
afterEach(async () => {
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true });
});

interface Scenario {
  readonly verdict: "passed" | "failed";
  readonly tracking: () => Promise<IssueRef["state"]>;
}

async function runKnownFailing({ verdict, tracking }: Scenario) {
  const dir = await folder();
  await writeFile(join(dir, "spec-results.json"), "{}");
  const calls: string[] = [];
  const logs: string[] = [];
  const github: GithubClient = {
    async issueState(number) {
      calls.push(`state ${number}`);
      return tracking();
    },
    async issuesWithLabel() {
      return [];
    },
    async createIssue() {
      calls.push("create");
      return NEW_ISSUE;
    },
    async editIssueBody() {},
    async comment(number) {
      calls.push(`comment ${number}`);
    },
    async reopen(number) {
      calls.push(`reopen ${number}`);
    },
    async addLabels() {},
    async ensureLabels() {},
    async uploadEvidence(number, _name, kind) {
      return {
        kind,
        url: `https://github.com/MikeBild/subkit/issues/${number}/artifacts/1`,
        sha256: "e".repeat(64),
      };
    },
  };
  const ticket = { id: "ticket", receiptPath: "/receipt", receiptToken: "synthetic" };
  const sofakit: SofakitClient = {
    openInitial: async () => ticket,
    openRetest: async () => ticket,
    submitReceipt: async (_ticket, receipt) => receipt.outcome,
    async handOffRegression({ number }) {
      calls.push(`handoff ${number}`);
    },
    callTool: async () => null,
  };
  const request: RunRequest = {
    repo: "MikeBild/subkit",
    catalog: catalogWith({ status: "known-failing", issue: TRACKING }),
    catalogVersion: "v1",
    suites: ["api"],
    subject: validateSubject({
      kind: "main",
      tag: mainTag("14.20.1", "c".repeat(40)),
      version: "14.20.1",
      commit: "c".repeat(40),
      engineImage: "synthetic",
      artifactSha256: "d".repeat(64),
      assetsDir: "/subject",
      assetDigests: {},
    }),
    subjectEnv: {},
    trigger: "nightly",
    occurrence: "nightly-2027-01-01",
    runnerRevision: "c".repeat(40),
    runUrl,
    attemptId: "1-1",
    workDir: dir,
    root: process.cwd(),
    platform: "linux-x64",
  };
  const [report] = await runSuites(request, {
    github,
    sofakit,
    log: (line) => logs.push(line),
    execute: async () => ({
      run: {
        exitCode: 0,
        timedOut: false,
        receipt: {
          cases: [
            verdict === "passed"
              ? { id: "create-key", status: "passed" }
              : {
                  id: "create-key",
                  status: "failed",
                  steps: [{ status: "failed", expected: "Returns 201", actual: "HTTP 500" }],
                },
          ],
        },
        cleanupVerified: true,
        evidenceComplete: true,
      },
      evidenceDir: dir,
      logPath: join(dir, "suite.log"),
    }),
  });
  return { report: report!, calls, logs: logs.join("\n") };
}

describe("bug #1818: a known-failing entry names its tracking issue", () => {
  for (const issue of [undefined, null, 0, -1, 1.5, "1793"])
    test(`the catalog refuses issue ${JSON.stringify(issue)} and says what is missing`, () => {
      expect(() => catalogWith({ status: "known-failing", issue })).toThrow(
        "create-key is known-failing and needs issue, the number of the GitHub issue that tracks its defect",
      );
    });

  test("the catalog accepts a tracked defect, and other statuses without a number", () => {
    expect(catalogWith({ status: "known-failing", issue: TRACKING }).journeys[0]?.issue).toBe(
      TRACKING,
    );
    for (const status of ["automated", "blocked", "spec-only"])
      expect(catalogWith({ status }).journeys).toHaveLength(1);
  });

  test("the generated spec asks for the issue number", () => {
    const journey: Journey = {
      id: "create-key",
      surface: "http",
      status: "spec-only",
      criteria: ["Returns 201"],
    };
    const rule = renderSpec({ id: "QA-1", surface: "http", journeys: [journey] })
      .split("\n")
      .find((line) => line.includes("`known-failing`"));
    expect(rule).toContain("`reason`");
    expect(rule).toContain("`issue` to the number of the GitHub issue that tracks it");
  });
});

describe("bug #1818: a failing known-failing journey", () => {
  test("files nothing while its tracking issue is open", async () => {
    const { report, calls } = await runKnownFailing({
      verdict: "failed",
      tracking: async () => "open",
    });
    expect(calls).toEqual([`state ${TRACKING}`]);
    expect(report.cases[0]).toMatchObject({
      status: "failed",
      issue: TRACKING,
      publication: { status: "published", runUrl },
    });
  });

  test("is reported like any other failure once its tracking issue is closed", async () => {
    const { report, calls, logs } = await runKnownFailing({
      verdict: "failed",
      tracking: async () => "closed",
    });
    expect(calls).toEqual([`state ${TRACKING}`, "create", `handoff ${NEW_ISSUE}`]);
    expect(report.cases[0]).toMatchObject({
      status: "failed",
      issue: NEW_ISSUE,
      publication: { status: "published", runUrl },
    });
    expect(logs).toContain(`#${TRACKING}`);
  });

  test("shows a failed publication when the tracking issue cannot be read", async () => {
    const { report, calls, logs } = await runKnownFailing({
      verdict: "failed",
      tracking: async () => {
        throw new Error("gh api exited 1");
      },
    });
    expect(calls).toEqual([`state ${TRACKING}`]);
    expect(report.cases[0]).toMatchObject({
      status: "failed",
      publication: { status: "failed", reason: "publication-error", runUrl },
    });
    expect(logs).toContain("could not publish create-key");
  });

  test("is reported as passed without an issue when it passes", async () => {
    const { report, calls } = await runKnownFailing({
      verdict: "passed",
      tracking: async () => "open",
    });
    expect(report.outcome).toBe("passed");
    expect(report.cases).toEqual([{ id: "create-key", status: "passed" }]);
    expect(calls).toEqual([]);
  });
});

test("the GitHub client reads the state of one issue", async () => {
  const dir = await folder();
  const gh = join(dir, "gh");
  await writeFile(
    gh,
    `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/calls"
case "$2" in
  */issues/1) echo '{"number":1,"state":"open"}' ;;
  */issues/2) echo '{"number":2,"state":"closed"}' ;;
  *) echo 'Not Found' >&2; exit 1 ;;
esac
`,
  );
  await chmod(gh, 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${dir}:${path}`;
  try {
    const client = githubClient("MikeBild/subkit", dir);
    expect(await client.issueState(1)).toBe("open");
    expect(await client.issueState(2)).toBe("closed");
    await expect(client.issueState(3)).rejects.toThrow("Not Found");
    expect(await readFile(join(dir, "calls"), "utf8")).toContain(
      "api repos/MikeBild/subkit/issues/1",
    );
  } finally {
    process.env.PATH = path;
  }
});
