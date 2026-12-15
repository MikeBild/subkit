import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { GithubClient, IssueRef } from "../adapters/github.ts";
import { listFiles } from "../adapters/system.ts";
import { selectEvidence } from "../core/evidence.ts";
import {
  containsSecret,
  type Finding,
  issueBody,
  issueTitle,
  labelsFor,
  markerOf,
  type PublishedEvidence,
  publicProblem,
  stillFailingComment,
} from "../core/publication.ts";

export type PublicationReason =
  | "raw-html"
  | "possible-credential"
  | "private-reference"
  | "unapproved-link"
  | "publication-error";

const refusalMessages: Readonly<Record<PublicationReason, string>> = {
  "raw-html": "raw HTML",
  "possible-credential": "possible credential value",
  "private-reference": "private reference",
  "unapproved-link": "unapproved link",
  "publication-error": "publication error",
};

export class PublicationRefused extends Error {
  readonly reason: PublicationReason;

  constructor(problem: string, context: string) {
    const reason: PublicationReason =
      problem === "raw HTML"
        ? "raw-html"
        : problem === "possible credential value"
          ? "possible-credential"
          : problem === "private reference"
            ? "private-reference"
            : problem.startsWith("unapproved link ")
              ? "unapproved-link"
              : "publication-error";
    super(`Refusing to publish ${context}: ${refusalMessages[reason]}`);
    this.reason = reason;
  }
}

export interface PublishedFinding {
  readonly number: number;
  readonly created: boolean;
  readonly reopened: boolean;
  readonly evidence: readonly PublishedEvidence[];
  readonly skipped: readonly string[];
}

export class IssueLedger {
  private issues: IssueRef[] | null = null;
  constructor(private readonly github: GithubClient) {}

  async find(marker: string): Promise<IssueRef | undefined> {
    this.issues ??= [...(await this.github.issuesWithLabel("found-by-qa"))];
    return this.issues.find((issue) => issue.body.includes(marker));
  }

  remember(issue: IssueRef): void {
    this.issues = [...(this.issues ?? []).filter((entry) => entry.number !== issue.number), issue];
  }
}

async function uploadEvidence(
  github: GithubClient,
  number: number,
  finding: Finding,
  evidenceDir: string,
): Promise<{ evidence: PublishedEvidence[]; skipped: string[] }> {
  const files = (await listFiles(evidenceDir)).map((file) => ({
    ...file,
    path: join(evidenceDir, file.path),
  }));
  const candidates = selectEvidence(files, finding.verdict.id, finding.verdict.evidence);
  const evidence: PublishedEvidence[] = [];
  const skipped: string[] = [];
  const stamp = Date.now().toString(36);
  for (const [index, candidate] of candidates.entries()) {
    const name = `${candidate.kind}-${index + 1}-${stamp}-${finding.journey.id}`.slice(0, 100);
    if (candidate.kind !== "screenshot") {
      const content = await readFile(candidate.path, "utf8").catch(() => null);
      if (content === null || containsSecret(content)) {
        skipped.push(`${candidate.kind}: withheld, possible credential or unreadable`);
        continue;
      }
    }
    try {
      evidence.push(await github.uploadEvidence(number, name, candidate.kind, candidate.path));
    } catch (error) {
      skipped.push(
        `${candidate.kind}: ${error instanceof Error ? error.message : "upload failed"}`,
      );
    }
  }
  return { evidence, skipped };
}

export async function publishFinding(
  github: GithubClient,
  ledger: IssueLedger,
  finding: Finding,
  evidenceDir: string,
): Promise<PublishedFinding> {
  const marker = await markerOf(finding.journey.id, finding.verdict);
  const existing = await ledger.find(marker);
  if (existing) {
    const reopened = existing.state === "closed";
    if (reopened) await github.reopen(existing.number);
    const { evidence, skipped } = await uploadEvidence(
      github,
      existing.number,
      finding,
      evidenceDir,
    );
    const comment = stillFailingComment(finding, evidence);
    if (publicProblem(comment)) throw new PublicationRefused(publicProblem(comment)!, "a comment");
    await github.comment(existing.number, comment);
    ledger.remember({ ...existing, state: "open" });
    return { number: existing.number, created: false, reopened, evidence, skipped };
  }
  const draft = issueBody(finding, marker, []);
  const problem = publicProblem(draft);
  if (problem) throw new PublicationRefused(problem, finding.journey.id);
  const number = await github.createIssue(issueTitle(finding), draft, labelsFor(finding));
  const { evidence, skipped } = await uploadEvidence(github, number, finding, evidenceDir);
  const body = issueBody(finding, marker, evidence);
  if (!publicProblem(body)) await github.editIssueBody(number, body);
  ledger.remember({ number, state: "open", body, labels: labelsFor(finding) });
  return { number, created: true, reopened: false, evidence, skipped };
}
