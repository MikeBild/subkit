import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GithubClient, IssueRef } from "../adapters/github.ts";
import type { SofakitClient } from "../adapters/sofakit.ts";
import type { SuiteExecution } from "../adapters/suite.ts";
import { parseCatalog } from "../core/catalog.ts";
import { mainTag, validateSubject } from "../core/subject.ts";
import { grow } from "./grow.ts";
import { type RunRequest, runSuites } from "./run.ts";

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

describe("runSuites", () => {
  test("bulk launcher reservations bind every suite case to its catalog expectation and source", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "launcher-case-metadata-"));
    const name = "launcher-clipper-desktop-http-snapshot-attachment-b";
    const original = parseCatalog(JSON.parse(await readFile("qa/journeys/catalog.json", "utf8")));
    const suite = original.suites[name]!;
    const cases = original.journeys.filter((journey) => journey.suite === name);
    try {
      // Only exercise reservation creation. The release journey itself runs on Linux.
      await runSuites(
        request({
          workDir,
          root: process.cwd(),
          suites: [name],
          only: [suite.cases[0]!],
          catalog: { ...original, suites: { [name]: { ...suite, command: ["true"] } } },
        }),
        { github: null, sofakit: null, log: () => {} },
      );
      const reservation = JSON.parse(
        await readFile(join(workDir, name, "evidence", "reservation.json"), "utf8"),
      );
      expect(reservation.selectedCases).toEqual([suite.cases[0]]);
      expect(Object.keys(reservation.goals).sort()).toEqual([...suite.cases].sort());
      expect(Object.keys(reservation.doc_proof).sort()).toEqual([...suite.cases].sort());
      for (const item of cases) {
        expect(reservation.goals[item.id]).toBe(item.expected);
        expect(reservation.doc_proof[item.id]).toBe(`${item.source!.path}:${item.source!.line}`);
      }
      expect(reservation.release).toEqual({ commit: subject.commit, tag: subject.tag });
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  test("a new major finding opens one issue with evidence and goes to the fixer", async () => {
    const gh = fakeGithub();
    const sk = fakeSofakit();
    const reports = await runSuites(request(), {
      github: gh.github,
      sofakit: sk.sofakit,
      log: () => {},
      execute: () => failingExecution(["create-key"]),
    });
    expect(reports[0]).toMatchObject({
      outcome: "regression",
      cases: [{ id: "create-key", issue: 100 }, { id: "rename-key" }],
    });
    expect(gh.calls).toEqual([
      "list",
      "create 100 bug,found-by-qa,severity:major,surface:http",
      "upload 100 screenshot",
      "upload 100 api_payload",
      "edit 100",
    ]);
    expect(sk.calls).toEqual(["open", "receipt regression 3", "handoff 100"]);
  });

  test("a selection across suites judges each suite only by its own journeys", async () => {
    const seen: (readonly string[] | undefined)[] = [];
    const reports = await runSuites(request({ only: ["create-key", "other-suite-journey"] }), {
      github: null,
      sofakit: null,
      log: () => {},
      execute: (_name, _suite, context) => {
        seen.push(context.only);
        return failingExecution([]);
      },
    });
    expect(seen).toEqual([["create-key"]]);
    expect(reports[0]?.cases.map((row) => row.id)).toEqual(["create-key"]);
  });

  test("the same failure on the next night only comments and is not handed over again", async () => {
    const first = fakeGithub();
    const ports = {
      github: first.github,
      sofakit: fakeSofakit().sofakit,
      log: () => {},
      execute: () => failingExecution(["create-key"]),
    };
    await runSuites(request(), ports);
    const again = fakeGithub(first.issues);
    const sk = fakeSofakit();
    await runSuites(request({ occurrence: "nightly-2026-12-05-cccccccccccc" }), {
      ...ports,
      github: again.github,
      sofakit: sk.sofakit,
    });
    expect(again.calls.filter((call) => call.startsWith("create"))).toEqual([]);
    expect(again.calls).toContain("comment 100");
    expect(sk.calls).toEqual(["open", "receipt regression 3"]);
  });

  test("a failure after the fix reopens the closed issue and hands it over again", async () => {
    const first = fakeGithub();
    const ports = {
      github: first.github,
      sofakit: fakeSofakit().sofakit,
      log: () => {},
      execute: () => failingExecution(["create-key"]),
    };
    await runSuites(request(), ports);
    const closed = first.issues.map((issue) => ({ ...issue, state: "closed" as const }));
    const again = fakeGithub(closed);
    const sk = fakeSofakit();
    await runSuites(request(), { ...ports, github: again.github, sofakit: sk.sofakit });
    expect(again.calls).toContain("reopen 100");
    expect(sk.calls).toContain("handoff 100");
  });

  test("minor findings are filed but wait for a human", async () => {
    const gh = fakeGithub();
    const sk = fakeSofakit();
    await runSuites(request(), {
      github: gh.github,
      sofakit: sk.sofakit,
      log: () => {},
      execute: () => failingExecution(["rename-key"]),
    });
    expect(gh.calls.some((call) => call.includes("severity:minor"))).toBe(true);
    expect(sk.calls).not.toContain("handoff 100");
  });

  test("a retest regression reopens through the issue, never through a new initial repair", async () => {
    const gh = fakeGithub();
    const sk = fakeSofakit();
    await runSuites(request({ retest: { number: 100, journey: "create-key" } }), {
      github: gh.github,
      sofakit: sk.sofakit,
      log: () => {},
      execute: () => failingExecution(["create-key"]),
    });
    expect(sk.calls[0]).toBe("retest");
    expect(sk.calls.some((call) => call.startsWith("handoff"))).toBe(false);
  });

  test("a passing suite reports its receipt digest as evidence", async () => {
    const sk = fakeSofakit();
    const reports = await runSuites(request(), {
      github: null,
      sofakit: sk.sofakit,
      log: () => {},
      execute: () => failingExecution([]),
    });
    expect(reports[0]?.outcome).toBe("passed");
    expect(sk.calls).toEqual(["open", "receipt passed 1"]);
  });
});

describe("grow", () => {
  test("reads the task number from the write_spec result and labels the task", async () => {
    const growable = parseCatalog({
      schemaVersion: 1,
      product: "MikeBild/subkit",
      suites: {},
      journeys: [
        { id: "s-one", surface: "cli", status: "spec-only", criteria: ["Shows the version"] },
      ],
    });
    const labeled: string[] = [];
    const tools: string[] = [];
    const { github } = fakeGithub();
    const { sofakit } = fakeSofakit();
    const result = await grow(
      "MikeBild/subkit",
      growable,
      [],
      { total: 1, perSpec: 5, maxOpen: 4, dryRun: false },
      {
        github: {
          ...github,
          async addLabels(number, labels) {
            labeled.push(`${number} ${labels.join(",")}`);
          },
        },
        sofakit: {
          ...sofakit,
          async callTool(name) {
            tools.push(name);
            return name === "write_spec"
              ? { task: { repo: "MikeBild/subkit", number: 1017 } }
              : { task: { number: 1017 } };
          },
        },
        log: () => {},
      },
    );
    expect(result.created).toEqual([1017]);
    expect(labeled).toEqual(["1017 journey-growth"]);
    expect(tools).toEqual(["write_spec", "approve_spec"]);
  });

  test("approves growth tasks whose revised spec waits in review", async () => {
    const empty = parseCatalog({
      schemaVersion: 1,
      product: "MikeBild/subkit",
      suites: {},
      journeys: [],
    });
    const tools: string[] = [];
    const { github } = fakeGithub();
    const { sofakit } = fakeSofakit();
    const status: Record<number, string> = { 1040: "spec-review", 1041: "drafting" };
    await grow(
      "MikeBild/subkit",
      empty,
      [],
      { total: 0, perSpec: 5, maxOpen: 2, dryRun: false },
      {
        github: {
          ...github,
          async issuesWithLabel() {
            return [1040, 1041].map((number) => ({
              number,
              state: "open",
              title: "",
              body: "",
              labels: [],
            }));
          },
        },
        sofakit: {
          ...sofakit,
          async callTool(name, args) {
            const number = args.number as number;
            tools.push(`${name} ${number}`);
            return name === "get_task"
              ? { task: { status: status[number] } }
              : { task: { number } };
          },
        },
        log: () => {},
      },
    );
    expect(tools).toEqual(["get_task 1040", "approve_spec 1040", "get_task 1041"]);
  });
});

test("exit-77 prerequisite survives missing evidence in console and published cases", async () => {
  const execution = await failingExecution([]);
  const logs: string[] = [];
  try {
    const reports = await runSuites(request(), {
      github: null,
      sofakit: null,
      log: (line) => logs.push(line),
      execute: async () => ({
        ...execution,
        run: {
          ...execution.run,
          exitCode: 77,
          evidenceComplete: false,
          receipt: {
            cases: ["create-key", "rename-key"].map((id) => ({
              id,
              status: "blocked",
              reason: "Docker Compose is required",
            })),
          },
        },
      }),
    });
    expect(reports[0]?.reason).toContain("Docker Compose is required");
    expect(JSON.stringify(reports[0]?.cases)).toContain("Docker Compose is required");
    expect(logs.join("\n")).toContain("Docker Compose is required");
  } finally {
    await rm(execution.evidenceDir, { recursive: true, force: true });
  }
});
