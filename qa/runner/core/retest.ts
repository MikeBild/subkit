export interface RetestReport {
  readonly suite: string;
  readonly outcome: string;
  readonly reason: string;
  readonly cases: readonly { readonly id: string; readonly status: string }[];
}

export type RetestVerdict =
  | { readonly kind: "passed" }
  | { readonly kind: "missing" }
  | {
      readonly kind: "not-passed";
      readonly statuses: readonly string[];
      readonly reasons: readonly string[];
    };

/** A retest verifies its journey only when every reported case of that journey passed. */
export function retestVerdict(reports: readonly RetestReport[], journey: string): RetestVerdict {
  const reporting = reports.filter((report) => report.cases.some((row) => row.id === journey));
  if (reporting.length === 0) return { kind: "missing" };
  const statuses = reporting.flatMap((report) =>
    report.cases.filter((row) => row.id === journey).map((row) => row.status),
  );
  if (statuses.every((status) => status === "passed")) return { kind: "passed" };
  return {
    kind: "not-passed",
    statuses,
    reasons: reporting.map((report) => `${report.suite}: ${report.outcome}, ${report.reason}`),
  };
}

/**
 * Suites the runner could not start (for example a refused verification ticket), as log lines.
 * A suite that evaluated its cases but lost its receipt is not listed: its cases still decide.
 */
export function suitesNotRun(
  reports: readonly {
    readonly suite: string;
    readonly cases: readonly unknown[];
    readonly error?: string;
  }[],
): readonly string[] {
  return reports.flatMap((report) =>
    report.error === undefined || report.cases.length > 0
      ? []
      : [`${report.suite}: ${report.error}`],
  );
}
