import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { GithubClient, IssueRef } from "../adapters/github.ts";
import { listFiles } from "../adapters/system.ts";
import { kindOf, MAX_EVIDENCE_BYTES, selectEvidence } from "../core/evidence.ts";
import {
  containsSecret,
  type EvidenceKind,
  type EvidenceReport,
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
  readonly evidence: EvidenceReport;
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
): Promise<Pick<EvidenceReport, "attached" | "failed">> {
  const files = (await listFiles(evidenceDir)).map((file) => ({
    ...file,
    path: join(evidenceDir, file.path),
  }));
  const candidates = selectEvidence(files, finding.verdict.id, finding.verdict.evidence);
  const attached: PublishedEvidence[] = [];
  const failed: { kind: EvidenceKind; reason: string }[] = [];
  const stamp = Date.now().toString(36);
  for (const [index, { kind, path }] of candidates.entries()) {
    const name = `${kind}-${index + 1}-${stamp}-${finding.journey.id}`.slice(0, 100);
    if (kind !== "screenshot") {
      const problem = await textProblem(path);
      if (problem) {
        failed.push({ kind, reason: problem });
        continue;
      }
    }
    try {
      attached.push(await github.uploadEvidence(number, name, kind, path));
    } catch (error) {
      failed.push({ kind, reason: error instanceof Error ? error.message : "upload failed" });
    }
  }
  return { attached, failed };
}

async function textProblem(path: string): Promise<string | null> {
  const content = await readFile(path, "utf8").catch(() => null);
  if (content === null) return "it cannot be read";
  return containsSecret(content) ? "it may contain a credential" : null;
}

async function keepEvidence(
  finding: Finding,
  evidenceDir: string,
  keepDir: string,
): Promise<Pick<EvidenceReport, "kept" | "withheld">> {
  const { id, evidence } = finding.verdict;
  const files = (await listFiles(evidenceDir)).filter(
    (file) => evidence.includes(file.path) || file.path.split("/").includes(id),
  );
  const kept: string[] = [];
  const withheld: { file: string; reason: string }[] = [];
  for (const { path, size } of files) {
    const source = join(evidenceDir, path);
    const kind = kindOf(path);
    const problem =
      size === 0
        ? "it is empty"
        : size > MAX_EVIDENCE_BYTES
          ? "it is too large"
          : kind === null
            ? "it cannot be checked for credentials"
            : kind === "screenshot"
              ? null
              : await textProblem(source);
    if (problem) {
      withheld.push({ file: path, reason: problem });
      continue;
    }
    const target = join(keepDir, finding.journey.id, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
    kept.push(path);
  }
  return { kept, withheld };
}

export async function publishFinding(
  github: GithubClient,
  ledger: IssueLedger,
  finding: Finding,
  evidenceDir: string,
  keepDir: string,
): Promise<PublishedFinding> {
  const marker = await markerOf(finding.journey.id, finding.verdict);
  const collect = async (number: number): Promise<EvidenceReport> => ({
    ...(await uploadEvidence(github, number, finding, evidenceDir)),
    ...(await keepEvidence(finding, evidenceDir, keepDir)),
  });
  const existing = await ledger.find(marker);
  if (existing) {
    const reopened = existing.state === "closed";
    if (reopened) await github.reopen(existing.number);
    const report = await collect(existing.number);
    const comment = stillFailingComment(finding, report);
    if (publicProblem(comment)) throw new PublicationRefused(publicProblem(comment)!, "a comment");
    await github.comment(existing.number, comment);
    ledger.remember({ ...existing, state: "open" });
    return { number: existing.number, created: false, reopened, evidence: report };
  }
  const draft = issueBody(finding, marker, null);
  const problem = publicProblem(draft);
  if (problem) throw new PublicationRefused(problem, finding.journey.id);
  const number = await github.createIssue(issueTitle(finding), draft, labelsFor(finding));
  const report = await collect(number);
  const body = issueBody(finding, marker, report);
  if (!publicProblem(body)) await github.editIssueBody(number, body);
  ledger.remember({ number, state: "open", body, labels: labelsFor(finding) });
  return { number, created: true, reopened: false, evidence: report };
}
