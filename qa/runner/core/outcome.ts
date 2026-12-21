import type { Suite } from "./catalog.ts";

export type CaseStatus = "passed" | "failed" | "blocked" | "inconclusive";
export type SuiteOutcome = "passed" | "regression" | "blocked" | "inconclusive";

export interface CaseVerdict {
  readonly id: string;
  readonly status: CaseStatus;
  readonly expected?: string | undefined;
  readonly actual?: string | undefined;
  readonly evidence: readonly string[];
}

export interface SuiteRun {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly receipt: unknown;
  readonly cleanupVerified: boolean;
  readonly evidenceComplete?: boolean;
  /** The reason a launcher recorded for an early exit (runner.json `error`). */
  readonly launcherError?: string | undefined;
}

export interface SuiteResult {
  readonly outcome: SuiteOutcome;
  readonly cases: readonly CaseVerdict[];
  readonly reason: string;
}

const STATUS: Readonly<Record<string, CaseStatus>> = {
  passed: "passed",
  pass: "passed",
  failed: "failed",
  fail: "failed",
  product_failure: "failed",
  blocked: "blocked",
  skipped: "blocked",
  not_run: "blocked",
  inconclusive: "inconclusive",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const rendered = typeof value === "string" ? value : JSON.stringify(value);
  const trimmed = rendered.trim();
  return trimmed ? trimmed.slice(0, 2000) : undefined;
};

const evidenceOf = (row: Record<string, unknown>): string[] => {
  const found = new Set<string>();
  const add = (value: unknown) => {
    if (
      typeof value === "string" &&
      value.trim() &&
      !value.includes("..") &&
      !value.startsWith("/")
    )
      found.add(value.trim());
  };
  add(row.evidence);
  if (Array.isArray(row.evidence)) row.evidence.forEach(add);
  if (Array.isArray(row.screenshots)) row.screenshots.forEach(add);
  if (Array.isArray(row.steps))
    for (const step of row.steps) if (isRecord(step)) add(step.evidence);
  return [...found];
};

const firstFailedStep = (row: Record<string, unknown>): Record<string, unknown> | undefined =>
  Array.isArray(row.steps)
    ? (row.steps.find((step) => isRecord(step) && STATUS[String(step.status)] === "failed") as
        | Record<string, unknown>
        | undefined)
    : undefined;

function caseFrom(row: unknown, verified: boolean): CaseVerdict | null {
  if (!isRecord(row) || typeof row.id !== "string") return null;
  const raw = STATUS[String(row.status ?? row.verdict ?? row.outcome)] ?? "inconclusive";
  const status: CaseStatus =
    raw === "passed" || raw === "failed" ? (verified ? raw : "inconclusive") : raw;
  const step = firstFailedStep(row);
  const nested = isRecord(row.deviation) ? row.deviation.actual : undefined;
  const observation =
    typeof nested === "string" || typeof nested === "number" || typeof nested === "boolean"
      ? nested
      : undefined;
  return {
    id: row.id,
    status,
    expected: text(step?.expected ?? row.expected),
    actual: text(
      step?.actual ?? row.actual ?? row.reason ?? row.message ?? row.error ?? observation,
    ),
    evidence: evidenceOf(row),
  };
}

export function casesFrom(
  kind: Suite["kind"],
  receipt: unknown,
): {
  readonly cases: CaseVerdict[];
  readonly verified: boolean;
  readonly undecidedReceipt?: boolean;
} {
  if (!isRecord(receipt)) return { cases: [], verified: false };
  if (kind === "launcher") {
    const logsMatch =
      Array.isArray(receipt.engine_log_missing) &&
      receipt.engine_log_missing.length === 0 &&
      (!Array.isArray(receipt.engine_log_unexpected) || receipt.engine_log_unexpected.length === 0);
    const decisive = receipt.status === "passed" || receipt.status === "failed";
    const verified = logsMatch && decisive;
    const rows = Array.isArray(receipt.attempts) ? receipt.attempts : [];
    return {
      cases: rows.map((row) => caseFrom(row, verified)).filter((row) => row !== null),
      verified,
      undecidedReceipt: logsMatch && !decisive,
    };
  }
  const rows = Array.isArray(receipt.cases)
    ? receipt.cases
    : Array.isArray(receipt.journeys)
      ? receipt.journeys
      : [];
  return {
    cases: rows.map((row) => caseFrom(row, true)).filter((row) => row !== null),
    verified: true,
  };
}

export function assessSuite(suite: Suite, run: SuiteRun): SuiteResult {
  const { cases, verified, undecidedReceipt } = casesFrom(suite.kind, run.receipt);
  const known = new Set(suite.cases);
  const relevant = cases.filter((row) => known.has(row.id));
  const missing = suite.cases.filter((id) => !relevant.some((row) => row.id === id));
  const filled: CaseVerdict[] = [
    ...relevant,
    ...missing.map((id) => ({
      id,
      status: "inconclusive" as const,
      actual: "No verdict in the suite receipt",
      evidence: [],
    })),
  ];
  if (filled.some((row) => row.status === "failed"))
    return {
      outcome: "regression",
      cases: filled,
      reason: "At least one journey observed a contract violation",
    };
  if (run.timedOut)
    return { outcome: "blocked", cases: filled, reason: "The suite exceeded its time budget" };
  if (relevant.length === 0)
    return {
      outcome: "blocked",
      cases: filled,
      reason:
        (run.exitCode === 0
          ? "The suite wrote no usable receipt"
          : `The suite exited ${run.exitCode} without a receipt`) +
        (run.launcherError ? `: ${run.launcherError}` : ""),
    };
  if (run.exitCode === 77 && relevant.some((row) => row.status === "blocked"))
    return {
      outcome: "blocked",
      cases: filled,
      reason:
        [
          ...new Set(
            relevant
              .filter((row) => row.status === "blocked")
              .map((row) => row.actual)
              .filter(Boolean),
          ),
        ].join("; ") || "A journey was blocked by its environment",
    };
  if (!verified && filled.some((row) => row.status === "blocked"))
    return {
      outcome: "blocked",
      cases: filled,
      reason: "A journey was blocked by its environment",
    };
  if (!verified)
    return {
      outcome: "inconclusive",
      cases: filled,
      reason: undecidedReceipt
        ? "The launcher receipt has no decisive verdict"
        : "The suite could not verify its engine log",
    };
  if (!run.cleanupVerified)
    return { outcome: "blocked", cases: filled, reason: "The suite left resources behind" };
  if (run.evidenceComplete === false)
    return {
      outcome: "blocked",
      cases: filled,
      reason: "The suite did not write its required evidence",
    };
  if (filled.every((row) => row.status === "passed"))
    return { outcome: "passed", cases: filled, reason: "Every journey passed with readback" };
  if (filled.some((row) => row.status === "blocked"))
    return {
      outcome: "blocked",
      cases: filled,
      reason: "A journey was blocked by its environment",
    };
  return {
    outcome: "inconclusive",
    cases: filled,
    reason: "A journey reached no decisive observation",
  };
}

export function observedText(result: SuiteResult, diagnostic = ""): string {
  const counts = new Map<CaseStatus, number>();
  for (const row of result.cases) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const summary = [...counts].map(([status, count]) => `${status} ${count}`).join(", ");
  const lines = [`${result.reason}. Cases: ${summary}.`];
  for (const row of result.cases.filter((entry) => entry.status !== "passed")) {
    const line = `${row.status}: ${row.id}${row.actual ? ` — ${row.actual.replace(/\s+/g, " ")}` : ""}`;
    lines.push(line.slice(0, 300));
  }
  const head = lines.join("\n").slice(0, 2048);
  if (!diagnostic) return head;
  return `${head}\nLast suite output:\n${diagnostic.slice(-(4000 - head.length))}`;
}
