import type { Catalog, Journey } from "./catalog.ts";
import { publicProblem, redact } from "./publication.ts";

/** A suite that should have run and gave no verdict in its last `runs` runs in a row. */
export interface LostVerdict {
  readonly suite: string;
  readonly runs: number;
  readonly firstRunUrl: string;
  readonly journeys: readonly string[];
  readonly reason: string;
}

/** What one journeys run leaves for the next one to compare with. */
export interface VerdictState {
  readonly schema: "journeys-lost-verdicts.v1";
  readonly runUrl: string;
  readonly suites: readonly LostVerdict[];
}

export interface VerdictReport {
  readonly suite: string;
  readonly outcome: string;
  readonly reason: string;
  readonly cases: readonly {
    readonly id: string;
    readonly status: string;
    readonly actual?: string | undefined;
  }[];
}

export interface VerdictRun {
  readonly catalog: Catalog;
  readonly planned: readonly string[];
  readonly reports: readonly VerdictReport[];
  readonly runUrl: string;
}

/** The collected issue names a suite from the second run in a row on. */
const LISTED_AFTER = 2;
const MAX_REASON = 300;
/** GitHub refuses an issue body above 65536 characters. */
const MAX_BODY = 60_000;

export const LOST_VERDICT_MARKER = "<!-- subkit-journeys:suites-without-verdict -->";

export const lacksVerdict = (outcome: string): boolean =>
  outcome === "blocked" || outcome === "inconclusive";

const shouldRun = (journey: Journey | undefined): boolean =>
  journey?.status === "automated" || journey?.status === "known-failing";

function lostIn(
  run: VerdictRun,
  journeys: ReadonlyMap<string, Journey>,
  suite: string,
): Pick<LostVerdict, "journeys" | "reason"> | null {
  const expected = (run.catalog.suites[suite]?.cases ?? []).filter((id) =>
    shouldRun(journeys.get(id)),
  );
  if (expected.length === 0) return null;
  const reports = run.reports.filter((report) => report.suite === suite);
  if (reports.length === 0)
    return { journeys: expected, reason: "No shard reported a result for this suite" };
  const report = reports.find((entry) => lacksVerdict(entry.outcome));
  if (!report) return null;
  const undecided = report.cases.filter((row) => lacksVerdict(row.status));
  const lost = undecided.filter((row) => shouldRun(journeys.get(row.id)));
  // Only journeys the catalog blocks on purpose kept this suite from a verdict.
  if (undecided.length > 0 && lost.length === 0) return null;
  const details = [...new Set(lost.flatMap((row) => (row.actual ? [row.actual] : [])))].filter(
    (detail) => !report.reason.includes(detail),
  );
  const reported = report.cases.map((row) => row.id).filter((id) => shouldRun(journeys.get(id)));
  return {
    journeys: lost.length ? lost.map((row) => row.id) : reported.length ? reported : expected,
    reason: [report.reason, ...details].join(": "),
  };
}

/**
 * Counts, per suite, the runs in a row without a verdict. A suite this run did not plan, for example
 * a main-only suite in a release run, keeps its count as long as the catalog still runs it.
 */
export function nextVerdictState(previous: VerdictState | null, run: VerdictRun): VerdictState {
  const journeys = new Map(run.catalog.journeys.map((journey) => [journey.id, journey]));
  const planned = new Set(run.planned);
  const before = new Map((previous?.suites ?? []).map((entry) => [entry.suite, entry]));
  const stillRuns = (suite: string) =>
    run.catalog.suites[suite]?.cases.some((id) => {
      const journey = journeys.get(id);
      return shouldRun(journey) && !journey?.releaseTarget;
    }) ?? false;
  const kept = [...before.values()].filter(
    (entry) => !planned.has(entry.suite) && stillRuns(entry.suite),
  );
  const counted = [...planned].flatMap((suite): LostVerdict[] => {
    const lost = lostIn(run, journeys, suite);
    if (!lost) return [];
    const earlier = before.get(suite);
    return [
      {
        suite,
        runs: (earlier?.runs ?? 0) + 1,
        firstRunUrl: earlier?.firstRunUrl ?? run.runUrl,
        ...lost,
      },
    ];
  });
  return {
    schema: "journeys-lost-verdicts.v1",
    runUrl: run.runUrl,
    suites: [...kept, ...counted].sort((a, b) => a.suite.localeCompare(b.suite)),
  };
}

export const listedSuites = (state: VerdictState): readonly LostVerdict[] =>
  state.suites.filter((entry) => entry.runs >= LISTED_AFTER);

export function parseVerdictState(raw: unknown): VerdictState {
  const state = raw as Partial<VerdictState> | null;
  if (state?.schema !== "journeys-lost-verdicts.v1" || !Array.isArray(state.suites))
    throw new Error("The verdict state of the previous run is not readable");
  return state as VerdictState;
}

/** One line of inline code, so a reason can neither mention a person nor format the issue. */
function publicReason(reason: string): string {
  const line = (redact(reason) ?? "").replace(/\s+/g, " ").replace(/`/g, "'").trim();
  if (publicProblem(line)) return "withheld, it may contain private data; see the workflow run";
  return `\`${line.length > MAX_REASON ? `${line.slice(0, MAX_REASON)}…` : line || "none"}\``;
}

const suiteSection = (entry: LostVerdict): string =>
  [
    `### \`${entry.suite}\``,
    "",
    `- **Reason:** ${publicReason(entry.reason)}`,
    `- **Without a verdict:** ${entry.runs} runs in a row, since [this run](${entry.firstRunUrl})`,
    `- **Journeys:** ${entry.journeys.map((id) => `\`${id}\``).join(", ")}`,
    "",
  ].join("\n");

export const lostVerdictTitle = "Journey suites without a verdict in two runs in a row";

export function lostVerdictBody(state: VerdictState): string {
  const listed = listedSuites(state);
  const sections: string[] = [];
  let size = 0;
  for (const section of listed.map(suiteSection)) {
    if (size + section.length > MAX_BODY) break;
    sections.push(section);
    size += section.length + 1;
  }
  const left = listed.slice(sections.length).map((entry) => entry.suite);
  return [
    `${listed.length} journey suites should run but gave no verdict in at least two runs in a row, so nobody knows whether their journeys work. Last checked in [this workflow run](${state.runUrl}).`,
    "",
    "Every journeys run updates this list. The issue closes itself once every listed suite has a verdict again.",
    "",
    ...sections,
    ...(left.length
      ? [`${left.length} more suites do not fit here; the workflow run lists them.`, ""]
      : []),
    LOST_VERDICT_MARKER,
  ].join("\n");
}
