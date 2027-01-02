import { isAbsolute, relative } from "node:path";

const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
export const PLAYWRIGHT_RECEIPT = "spec-results.json";
export const STEP_ATTACHMENT = "journey-step";

export type PlaywrightStatus = "passed" | "failed" | "timedOut" | "skipped" | "interrupted";

export interface JourneyStep {
  readonly action: string;
  readonly expected: string;
  readonly actual: string;
  readonly status: "passed" | "failed";
  readonly evidence?: readonly string[];
  readonly shows?: string;
}

export interface PlaywrightTestRecord {
  readonly journey: string | null;
  readonly title: string;
  readonly expectedStatus: PlaywrightStatus;
  readonly status: PlaywrightStatus;
  readonly error?: string | undefined;
  readonly defect?: string | undefined;
  readonly skipReason?: string | undefined;
  readonly steps: readonly JourneyStep[];
  readonly attachments: readonly { readonly name: string; readonly path?: string | undefined }[];
}

export interface ReceiptCase {
  readonly id: string;
  readonly title: string;
  readonly status: "passed" | "failed" | "blocked";
  readonly expected?: string;
  readonly actual?: string;
  readonly defect?: string;
  readonly steps: readonly (JourneyStep & { readonly id: string })[];
  readonly evidence: readonly string[];
}

export interface PlaywrightReceipt {
  readonly runner: "playwright";
  readonly cases: readonly ReceiptCase[];
}

const inside = (evidenceDir: string, path: string | undefined): string | null => {
  if (!path) return null;
  const rel = isAbsolute(path) ? relative(evidenceDir, path) : path;
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : null;
};

export const errorText = (error: unknown, pageText?: string): string => {
  const reason = (error instanceof Error ? error.message : String(error))
    .replace(ANSI_ESCAPE, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("at ") && !/^\d+ \|/.test(line))
    .filter((line) => !/^call log:$/i.test(line))
    .map((line) => line.replace(/^- /, ""))
    .slice(0, 6)
    .join(" · ")
    .slice(0, 600);
  const shown = pageText?.replace(/\s+/g, " ").trim();
  return shown ? `${reason} · The page showed: ${shown.slice(-400)}` : reason;
};

const firstLine = (text: string | undefined): string | undefined =>
  text
    ?.replace(ANSI_ESCAPE, "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, 600);

function caseOf(record: PlaywrightTestRecord, evidenceDir: string): ReceiptCase {
  const id = record.journey ?? "";
  const steps = record.steps.map((step, index) => ({ ...step, id: `${id}-${index + 1}` }));
  const evidence = [
    ...new Set([
      ...steps.flatMap((step) => step.evidence ?? []),
      ...record.attachments.flatMap((attachment) => {
        const path = inside(evidenceDir, attachment.path);
        return path ? [path] : [];
      }),
    ]),
  ];
  const base = { id, title: record.title, steps, evidence };
  const defect = record.defect ? { defect: record.defect } : {};
  if (record.status === "skipped")
    return {
      ...base,
      status: "blocked",
      actual: record.skipReason ?? "The environment could not run this journey",
    };
  const failedStep = steps.find((step) => step.status === "failed");
  if (record.status !== "passed") {
    const actual = failedStep?.actual ?? firstLine(record.error) ?? `Playwright ${record.status}`;
    if (record.defect && failedStep?.shows !== record.defect)
      return {
        ...base,
        ...defect,
        status: "blocked",
        expected:
          failedStep?.expected ?? "The journey reaches the step that shows the known defect",
        actual: `Stopped before the step that shows ${record.defect}: ${actual}`,
      };
    return {
      ...base,
      ...defect,
      status: "failed",
      expected: failedStep?.expected ?? "Every journey step reaches its expected state",
      actual: record.defect ? `Known defect ${record.defect}: ${actual}` : actual,
    };
  }
  if (record.expectedStatus === "failed" && record.defect)
    return {
      ...base,
      ...defect,
      status: "passed",
      actual: `Known defect ${record.defect} no longer reproduces; mark the journey automated`,
    };
  return { ...base, status: "passed" };
}

export function journeyReceipt(
  records: readonly PlaywrightTestRecord[],
  evidenceDir: string,
): PlaywrightReceipt {
  const byJourney = new Map<string, PlaywrightTestRecord>();
  for (const record of records) if (record.journey) byJourney.set(record.journey, record);
  return {
    runner: "playwright",
    cases: [...byJourney.values()].map((record) => caseOf(record, evidenceDir)),
  };
}
