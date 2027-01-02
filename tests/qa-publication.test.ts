import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GithubClient, IssueRef } from "../qa/runner/adapters/github.ts";
import type { SofakitClient } from "../qa/runner/adapters/sofakit.ts";
import { type RunRequest, readReports, runSuites } from "../qa/runner/app/run.ts";
import { parseCatalog } from "../qa/runner/core/catalog.ts";
import { issueBody, markerOf, publicProblem } from "../qa/runner/core/publication.ts";

const runUrl = "https://github.com/MikeBild/subkit/actions/runs/123";
const subject = {
  kind: "release" as const,
  tag: "v14.11.4",
  version: "14.11.4",
  commit: "a".repeat(40),
  artifactSha256: "b".repeat(64),
  engineImage: "synthetic",
  assetDigests: {},
};

async function fixture(action: string, actual = "Operation failed") {
  const dir = await mkdtemp(join(tmpdir(), "publication-test-"));
  const script = join(dir, "receipt.ts");
  await writeFile(
    script,
    `
    await Bun.write(process.env.QA_EVIDENCE + "/spec-results.json", JSON.stringify({
      cases: [{ id: "synthetic-failure", status: "failed",
        steps: [{ status: "failed", expected: "Operation succeeds", actual: ${JSON.stringify(actual)} }] }]
    }));
    await Bun.write(process.env.QA_EVIDENCE + "/runtime.log", "token=synthetic-private-value");
  `,
  );
  const request: RunRequest = {
    repo: "MikeBild/subkit",
    catalogVersion: "1",
    suites: ["synthetic"],
    catalog: parseCatalog({
      schemaVersion: 1,
      product: "MikeBild/subkit",
      suites: {
        synthetic: {
          kind: "receipt",
          platform: "linux-x64",
          command: ["bun", script],
          budgetMinutes: 1,
          subjects: ["release"],
          cases: ["synthetic-failure"],
        },
      },
      journeys: [
        {
          id: "synthetic-failure",
          surface: "http",
          status: "automated",
          suite: "synthetic",
          action,
          criteria: ["Operation succeeds"],
        },
      ],
    }),
    subject,
    subjectEnv: {},
    trigger: "release",
    occurrence: "release-123",
    runnerRevision: "c".repeat(40),
    runUrl,
    attemptId: "123-1",
    workDir: dir,
    root: process.cwd(),
    platform: "linux-x64",
  };
  const issues: IssueRef[] = [];
  const calls: string[] = [];
  const uploads: string[] = [];
  const github: GithubClient = {
    async issueState() {
      return "open";
    },
    async issuesWithLabel() {
      return issues;
    },
    async createIssue(_title, body, labels) {
      calls.push("create");
      issues.push({ number: 731, state: "open", body, labels });
      return 731;
    },
    async editIssueBody() {
      calls.push("edit");
    },
    async comment() {
      calls.push("comment");
    },
    async reopen() {
      calls.push("reopen");
    },
    async addLabels() {},
    async ensureLabels() {},
    async uploadEvidence(_number, _name, kind, path) {
      calls.push("upload");
      uploads.push(await readFile(path, "utf8"));
      return {
        kind,
        url: "https://github.com/user-attachments/files/123/proof.json",
        sha256: "d".repeat(64),
      };
    },
  };
  const ticket = { id: "ticket", receiptPath: "/receipt", receiptToken: "synthetic" };
  const sofakit: SofakitClient = {
    async openInitial() {
      return ticket;
    },
    async openRetest() {
      return ticket;
    },
    async submitReceipt(_ticket, receipt) {
      calls.push(`receipt:${receipt.outcome}`);
      return receipt.outcome;
    },
    async handOffRegression() {
      calls.push("handoff");
    },
    async callTool() {
      return null;
    },
  };
  const logs: string[] = [];
  const ports = {
    github,
    sofakit,
    log: (line: string) => {
      logs.push(line);
    },
  };
  const persist = async () => {
    const reports = await runSuites(request, ports);
    const path = join(dir, "report.json");
    await writeFile(path, JSON.stringify(reports));
    const proc = Bun.spawn(["bun", "qa/runner/cli.ts", "summary", path], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const summary = await new Response(proc.stdout).text();
    expect(await proc.exited).toBe(0);
    return { reports: await readReports([path]), summary };
  };
  return {
    request,
    ports,
    calls,
    issues,
    uploads,
    logs,
    persist,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

test("bug #1406: rejected publication remains a failed case in persisted report and summary", async () => {
  const f = await fixture("Use <private-widget> with private rejected content");
  try {
    const { reports, summary } = await f.persist();
    expect(reports[0]).toMatchObject({
      outcome: "regression",
      cases: [
        {
          status: "failed",
          publication: { status: "failed", reason: "raw-html", runUrl },
        },
      ],
    });
    expect(reports[0]!.cases[0]!.issue).toBeUndefined();
    expect(f.issues).toHaveLength(0);
    expect(f.calls).toEqual(["receipt:regression"]);
    expect(summary).toContain("synthetic-failure");
    expect(summary).toContain("raw-html");
    expect(summary).toContain(runUrl);
    expect(summary).toContain("failed");
    expect(JSON.stringify(reports) + summary).not.toContain("private rejected content");
    expect(JSON.stringify(reports) + summary).not.toContain("synthetic-private-value");
  } finally {
    await f.cleanup();
  }
});

test("valid publication records the adapter issue and repeated execution reuses it", async () => {
  const f = await fixture("Perform the operation");
  try {
    for (let i = 0; i < 2; i++) {
      const { reports, summary } = await f.persist();
      expect(reports[0]!.cases[0]).toMatchObject({
        status: "failed",
        issue: 731,
        publication: { status: "published", runUrl },
      });
      expect(summary).toContain("#731");
    }
    expect(f.issues).toHaveLength(1);
    expect(f.uploads).toHaveLength(2);
    expect(f.uploads.join("")).not.toContain("synthetic-private-value");
    expect(f.calls.filter((c) => c === "create")).toHaveLength(1);
    expect(f.calls.filter((c) => c === "comment")).toHaveLength(1);
    expect(f.calls.filter((c) => c === "handoff")).toHaveLength(1);
  } finally {
    await f.cleanup();
  }
});

test("disabled publication is explicit and distinct from refusal", async () => {
  const f = await fixture("Perform the operation");
  try {
    const reports = await runSuites(f.request, { ...f.ports, github: null });
    expect(reports[0]!.cases[0]).toMatchObject({
      status: "failed",
      publication: { status: "disabled", runUrl },
    });
    expect(f.calls).toEqual(["receipt:regression"]);
  } finally {
    await f.cleanup();
  }
});

test("adapter errors use a bounded reason without leaking exception content", async () => {
  const f = await fixture("Perform the operation");
  try {
    f.ports.github.issuesWithLabel = async () => {
      throw new Error("token=synthetic-private-value");
    };
    const { reports, summary } = await f.persist();
    expect(reports[0]!.cases[0]).toMatchObject({
      publication: { status: "failed", reason: "publication-error", runUrl },
    });
    expect(JSON.stringify(reports) + summary).not.toContain("synthetic-private-value");
    expect(f.calls).toEqual(["receipt:regression"]);
  } finally {
    await f.cleanup();
  }
});

test("the three release catalog entries are checked against unchanged publication rules", async () => {
  const catalog = parseCatalog(JSON.parse(await readFile("qa/journeys/catalog.json", "utf8")));
  for (const id of [
    "operator-blocks-and-reopens-local-connectors-without-restart",
    "operator-reaches-local-graphql-and-mcp-servers",
    "operator-is-refused-plain-http-to-remote-address-in-cockpit",
  ]) {
    const journey = catalog.journeys.find((j) => j.id === id)!;
    expect(journey).toBeDefined();
    const finding = {
      journey,
      verdict: {
        id,
        status: "failed" as const,
        expected: "Operation succeeds",
        actual: "Synthetic failure",
        evidence: [],
      },
      suite: journey.suite!,
      subject,
      runUrl,
      severity: "major" as const,
    };
    expect(publicProblem(issueBody(finding, "", null))).toBe("raw HTML");
    expect(
      publicProblem(
        issueBody(
          { ...finding, journey: { ...journey, action: "Perform the operation" } },
          "",
          null,
        ),
      ),
    ).not.toBe("raw HTML");
  }
});

for (const existing of [false, true]) {
  test(`bug #1406: ${existing ? "comment" : "issue"} refusal keeps its diagnostic and bounded report`, async () => {
    const f = await fixture("Perform the operation", "See file://private-evidence");
    try {
      if (existing) {
        f.issues.push({
          number: 731,
          state: "open",
          body: await markerOf("synthetic-failure", {
            id: "synthetic-failure",
            status: "failed",
            expected: "Operation succeeds",
            evidence: [],
          }),
          labels: ["found-by-qa"],
        });
      }
      const { reports, summary } = await f.persist();
      expect(f.logs.join("\n")).toContain(
        `Refusing to publish ${existing ? "a comment" : "synthetic-failure"}: private reference`,
      );
      expect(reports[0]!.cases[0]).toMatchObject({
        status: "failed",
        publication: { status: "failed", reason: "private-reference", runUrl },
      });
      expect(f.calls).not.toContain("create");
      expect(f.calls).not.toContain("comment");
      expect(f.calls).not.toContain("handoff");
      expect(JSON.stringify(reports) + summary).not.toContain("file://private-evidence");
    } finally {
      await f.cleanup();
    }
  });
}

for (const existing of [false, true]) {
  test(`bug #1406: ${existing ? "comment" : "issue"} refusal never logs rejected URLs`, async () => {
    const marker = "PRIVATE_URL_1406";
    const url = `https://example.test/${marker}`;
    const f = await fixture(`See ${url}`);
    try {
      if (existing) {
        const upload = f.ports.github.uploadEvidence;
        f.ports.github.uploadEvidence = async (...args) => ({
          ...(await upload(...args)),
          url,
        });
        f.issues.push({
          number: 731,
          state: "open",
          body: await markerOf("synthetic-failure", {
            id: "synthetic-failure",
            status: "failed",
            expected: "Operation succeeds",
            evidence: [],
          }),
          labels: ["found-by-qa"],
        });
      }
      const { reports, summary } = await f.persist();
      expect(reports[0]).toMatchObject({
        outcome: "regression",
        cases: [
          {
            status: "failed",
            publication: { status: "failed", reason: "unapproved-link", runUrl },
          },
        ],
      });
      expect(summary).toContain("unapproved-link");
      expect(summary).toContain(runUrl);
      expect(f.calls).not.toContain("create");
      expect(f.calls).not.toContain("comment");
      expect(f.calls).not.toContain("handoff");
      expect(f.calls).toContain("receipt:regression");
      expect(f.issues).toHaveLength(existing ? 1 : 0);
      expect(JSON.stringify(reports) + summary + f.logs.join("\n")).not.toContain(marker);
      expect(f.logs.join("\n")).toContain("unapproved link");
    } finally {
      await f.cleanup();
    }
  });
}
