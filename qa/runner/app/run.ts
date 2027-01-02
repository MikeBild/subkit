import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { GithubClient } from "../adapters/github.ts";
import type { ReleaseSubject, SofakitClient, Ticket } from "../adapters/sofakit.ts";
import { executeSuite, type SuiteContext } from "../adapters/suite.ts";
import { sha256File } from "../adapters/system.ts";
import type { Catalog, Platform } from "../core/catalog.ts";
import { assessSuite, observedText, type SuiteResult } from "../core/outcome.ts";
import { profileFor, selectedCases, type TriggerKind } from "../core/plan.ts";
import { diagnosticTail, type PublishedEvidence, severityOf } from "../core/publication.ts";
import { type Subject, subjectLabel } from "../core/subject.ts";
import {
  IssueLedger,
  type PublicationReason,
  PublicationRefused,
  publishFinding,
} from "./publish.ts";

export interface RunRequest {
  readonly repo: string;
  readonly catalog: Catalog;
  readonly catalogVersion: string;
  readonly suites: readonly string[];
  readonly subject: Subject;
  readonly subjectEnv: Readonly<Record<string, string>>;
  readonly trigger: TriggerKind;
  readonly occurrence: string;
  readonly runnerRevision: string;
  readonly runUrl: string;
  readonly attemptId: string;
  readonly workDir: string;
  readonly root: string;
  readonly platform: Platform;
  readonly browser?: string;
  readonly playwrightModule?: string;
  readonly only?: readonly string[];
  readonly retest?: { readonly number: number; readonly journey: string };
}

export interface RunPorts {
  readonly sofakit: SofakitClient | null;
  readonly github: GithubClient | null;
  readonly log: (line: string) => void;
  readonly execute?: typeof executeSuite;
}

export type PublicationResult =
  | { readonly status: "disabled" | "published"; readonly runUrl: string }
  | { readonly status: "failed"; readonly reason: PublicationReason; readonly runUrl: string };

export interface SuiteReport {
  readonly suite: string;
  readonly outcome: SuiteResult["outcome"];
  readonly reason: string;
  readonly cases: readonly {
    readonly id: string;
    readonly status: string;
    readonly actual?: string | undefined;
    readonly issue?: number | undefined;
    readonly publication?: PublicationResult;
  }[];
  readonly verification?: { readonly id: string; readonly state: string };
  readonly diagnostic?: string;
  readonly error?: string;
}

const HANDOFF_SEVERITIES = new Set(["critical", "major"]);

function releaseSubject(request: RunRequest): ReleaseSubject {
  return {
    release: request.subject.tag,
    revision: request.subject.commit,
    runnerRevision: request.runnerRevision,
    platform: request.platform,
    artifactSha256: request.subject.artifactSha256,
  };
}

async function openTicket(
  request: RunRequest,
  ports: RunPorts,
  name: string,
): Promise<Ticket | null> {
  if (!ports.sofakit) return null;
  const profile = profileFor(
    request.repo,
    name,
    request.catalog.suites[name]!,
    request.catalogVersion,
  );
  if (request.retest)
    return ports.sofakit.openRetest(
      profile,
      request.trigger,
      request.occurrence,
      releaseSubject(request),
      {
        number: request.retest.number,
        finding: request.retest.journey,
        fixRevision: request.subject.commit,
      },
    );
  return ports.sofakit.openInitial(
    profile,
    request.trigger,
    request.occurrence,
    releaseSubject(request),
  );
}

async function runOne(
  request: RunRequest,
  ports: RunPorts,
  name: string,
  index: number,
  ledger: IssueLedger | null,
): Promise<SuiteReport> {
  const suite = request.catalog.suites[name]!;
  const ticket = await openTicket(request, ports, name);
  const base = 20000 + index * 10;
  const context: SuiteContext = {
    root: request.root,
    workDir: request.workDir,
    subject: request.subject,
    subjectEnv: request.subjectEnv,
    journeys: request.catalog.journeys.filter((journey) => journey.suite === name),
    ports: [base, base + 1, base + 2],
    browser: request.browser,
    playwrightModule: request.playwrightModule,
    only: selectedCases(request.catalog, name, request.subject, request.only),
  };
  ports.log(`▶ ${name} on ${subjectLabel(request.subject)}`);
  const execution = await (ports.execute ?? executeSuite)(name, suite, context);
  const result = assessSuite(
    context.only?.length ? { ...suite, cases: context.only } : suite,
    execution.run,
  );
  ports.log(`  ${result.outcome}: ${result.reason}`);
  const diagnostic =
    result.outcome === "blocked" || result.outcome === "inconclusive"
      ? diagnosticTail(await readFile(execution.logPath, "utf8").catch(() => ""))
      : "";
  if (diagnostic) ports.log(diagnostic.replace(/^/gm, "    "));
  const journeys = new Map(request.catalog.journeys.map((journey) => [journey.id, journey]));
  const issues = new Map<string, number>();
  const publications = new Map<string, PublicationResult>();
  const evidence: PublishedEvidence[] = [];
  const handoffs: { number: number; severity: string }[] = [];
  for (const verdict of result.cases.filter((row) => row.status === "failed")) {
    const journey = journeys.get(verdict.id);
    if (!ports.github || !ledger) {
      publications.set(verdict.id, { status: "disabled", runUrl: request.runUrl });
      continue;
    }
    if (!journey) continue;
    const severity = severityOf(journey);
    const finding = {
      journey,
      verdict,
      suite: name,
      subject: request.subject,
      runUrl: request.runUrl,
      severity,
    };
    try {
      if (journey.status === "known-failing" && journey.issue) {
        if ((await ports.github.issueState(journey.issue)) === "open") {
          issues.set(verdict.id, journey.issue);
          publications.set(verdict.id, { status: "published", runUrl: request.runUrl });
          continue;
        }
        ports.log(
          `  ${verdict.id} still fails although its tracking issue #${journey.issue} is closed`,
        );
      }
      const published = await publishFinding(
        ports.github,
        ledger,
        finding,
        execution.evidenceDir,
        join(request.workDir, "failed-evidence"),
      );
      issues.set(verdict.id, published.number);
      publications.set(verdict.id, { status: "published", runUrl: request.runUrl });
      evidence.push(...published.evidence.attached);
      if (published.created || published.reopened)
        handoffs.push({ number: published.number, severity });
      ports.log(
        `  issue #${published.number} ${published.created ? "opened" : published.reopened ? "reopened" : "updated"} for ${verdict.id}`,
      );
      for (const { kind, reason } of published.evidence.failed)
        ports.log(`    evidence ${kind}: ${reason}`);
    } catch (error) {
      publications.set(verdict.id, {
        status: "failed",
        reason: error instanceof PublicationRefused ? error.reason : "publication-error",
        runUrl: request.runUrl,
      });
      ports.log(
        `  could not publish ${verdict.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const report: SuiteReport = {
    suite: name,
    outcome: result.outcome,
    reason: result.reason,
    cases: result.cases.map((row) => ({
      id: row.id,
      status: row.status,
      ...(row.status === "blocked" && row.actual ? { actual: row.actual } : {}),
      ...(issues.has(row.id) ? { issue: issues.get(row.id) } : {}),
      ...(publications.has(row.id) ? { publication: publications.get(row.id)! } : {}),
    })),
    ...(diagnostic ? { diagnostic } : {}),
  };
  let verification: SuiteReport["verification"];
  if (ticket && ports.sofakit) {
    const receiptFile = ["result.json", "spec-results.json", "cases.json", "receipts.json"].map(
      (file) => join(execution.evidenceDir, file),
    );
    const digests = await Promise.all(
      receiptFile.map((file) => sha256File(file).catch(() => null)),
    );
    const receiptDigest = digests.find((digest) => digest) ?? null;
    const proof = receiptDigest
      ? [{ url: `${request.runUrl}#${name}`, sha256: receiptDigest }]
      : [];
    const outcome =
      (result.outcome === "passed" || result.outcome === "regression") &&
      evidence.length + proof.length === 0
        ? "inconclusive"
        : result.outcome;
    const receiptId = `${request.attemptId}:${name}`;
    let state: string;
    try {
      state = await ports.sofakit.submitReceipt(ticket, {
        id: receiptId,
        journey: name,
        ...releaseSubject(request),
        outcome,
        observed: observedText(result, diagnostic),
        evidence: [...evidence.map(({ url, sha256 }) => ({ url, sha256 })), ...proof].slice(0, 32),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ports.log(`  ${name} receipt submission failed: ${message}`);
      return {
        ...report,
        outcome: "blocked",
        reason: "The verification receipt could not be submitted",
        error: message,
      };
    }
    verification = { id: ticket.id, state };
    if (outcome === "regression" && !request.retest)
      for (const handoff of handoffs.filter((entry) => HANDOFF_SEVERITIES.has(entry.severity)))
        await ports.sofakit
          .handOffRegression({
            id: ticket.id,
            number: handoff.number,
            receiptId,
            revision: request.subject.commit,
          })
          .then(() => ports.log(`  #${handoff.number} handed to the fixer`))
          .catch((error) =>
            ports.log(
              `  handoff of #${handoff.number} failed: ${error instanceof Error ? error.message : error}`,
            ),
          );
  }
  return { ...report, ...(verification ? { verification } : {}) };
}

export async function runSuites(
  request: RunRequest,
  ports: RunPorts,
): Promise<readonly SuiteReport[]> {
  const reports: SuiteReport[] = [];
  const ledger = ports.github ? new IssueLedger(ports.github) : null;
  for (const [index, name] of request.suites.entries()) {
    if (selectedCases(request.catalog, name, request.subject, request.only).length === 0) {
      ports.log(`  ${name}: no eligible cases for ${subjectLabel(request.subject)}`);
      continue;
    }
    try {
      reports.push(await runOne(request, ports, name, index, ledger));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ports.log(`  ${name} failed to run: ${message}`);
      reports.push({
        suite: name,
        outcome: "blocked",
        reason: "The runner could not complete the suite",
        cases: [],
        error: message,
      });
    }
  }
  return reports;
}

export async function readReports(paths: readonly string[]): Promise<SuiteReport[]> {
  const reports: SuiteReport[] = [];
  for (const path of paths)
    reports.push(...(JSON.parse(await readFile(path, "utf8")) as SuiteReport[]));
  return reports;
}
