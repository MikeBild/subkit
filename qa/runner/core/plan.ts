import {
  type Catalog,
  type Journey,
  type Platform,
  type Suite,
  TIERS,
  type Tier,
} from "./catalog.ts";
import type { Subject } from "./subject.ts";

export type TriggerKind = "nightly" | "release" | "manual";

export interface PlannedSuite {
  readonly name: string;
  readonly suite: Suite;
  readonly priority: number;
}

export interface PlanRequest {
  readonly platform: Platform;
  readonly subject: Subject;
  readonly only?: readonly string[] | undefined;
  readonly retestFirst?: ReadonlySet<string>;
}

export const selectedCases = (
  catalog: Catalog,
  name: string,
  subject: Subject,
  only?: readonly string[],
): readonly string[] => {
  const suite = catalog.suites[name];
  if (!suite?.subjects.includes(subject.kind)) return [];
  const journeys = new Map(catalog.journeys.map((journey) => [journey.id, journey]));
  const wanted = only?.length && !only.includes(name) ? new Set(only) : null;
  return suite.cases.filter((id) => {
    const journey = journeys.get(id);
    if (!journey || (journey.status !== "automated" && journey.status !== "known-failing"))
      return false;
    if (wanted && !wanted.has(id)) return false;
    const target = journey.releaseTarget;
    return (
      !target ||
      (subject.kind === "release" && subject.tag === target.tag && subject.commit === target.commit)
    );
  });
};

export interface UnplannedJourney {
  readonly id: string;
  readonly status: "not_run";
  readonly reason: string;
}

/** The platform whose run reports a journey that no suite runs, so it is reported exactly once. */
const homePlatform = (journey: Journey): Platform =>
  journey.surface === "desktop" ? "macos-arm64" : "linux-x64";

/**
 * Requested journey ids that no suite on any platform runs for this subject. Without a row they
 * would vanish from the report silently (#1611), so the run on the journey's home platform lists
 * them as not_run with the reason.
 */
export function unplannedJourneys(
  catalog: Catalog,
  platform: Platform,
  subject: Subject,
  only: readonly string[] | undefined,
): readonly UnplannedJourney[] {
  if (!only?.length) return [];
  const journeys = new Map(catalog.journeys.map((journey) => [journey.id, journey]));
  const runnable = new Set(
    Object.keys(catalog.suites).flatMap((name) => selectedCases(catalog, name, subject, only)),
  );
  return [...new Set(only)].flatMap((id) => {
    const journey = journeys.get(id);
    if (!journey || catalog.suites[id] || runnable.has(id) || homePlatform(journey) !== platform)
      return [];
    const automated = journey.status === "automated" || journey.status === "known-failing";
    const reason = automated
      ? "no suite runs it for this subject"
      : `not automated (catalog status ${journey.status})`;
    return [{ id, status: "not_run" as const, reason }];
  });
}

export interface BlockedSuite {
  readonly suite: string;
  readonly reason: string;
  readonly cases: readonly string[];
}

const runsHere = (suite: Suite, platform: Platform, subject: Subject) =>
  suite.platform === platform && suite.subjects.includes(subject.kind);

/**
 * Requested automated journeys whose suite cannot start in this run: it runs on another platform or
 * for another subject kind. A run that plans its own suites (a local `run --only <id>`) reports them
 * as blocked with the missing environment instead of dropping them silently (QA-14485 AC-4). Runs
 * that name their suites (the sharded workflow) never call this: the shard of the journey's own
 * platform reports it there.
 */
export function blockedByEnvironment(
  catalog: Catalog,
  platform: Platform,
  subject: Subject,
  only: readonly string[] | undefined,
): readonly BlockedSuite[] {
  if (!only?.length) return [];
  const journeys = new Map(catalog.journeys.map((journey) => [journey.id, journey]));
  const runnable = new Set(
    Object.entries(catalog.suites)
      .filter(([, suite]) => runsHere(suite, platform, subject))
      .flatMap(([name]) => selectedCases(catalog, name, subject, only)),
  );
  const blocked = new Map<string, string[]>();
  for (const id of new Set(only)) {
    const journey = journeys.get(id);
    if (!journey || runnable.has(id)) continue;
    if (journey.status !== "automated" && journey.status !== "known-failing") continue;
    const name = Object.keys(catalog.suites).find((key) => catalog.suites[key]!.cases.includes(id));
    if (!name || runsHere(catalog.suites[name]!, platform, subject)) continue;
    blocked.set(name, [...(blocked.get(name) ?? []), id]);
  }
  return [...blocked].map(([name, cases]) => {
    const suite = catalog.suites[name]!;
    return {
      suite: name,
      reason: `${name} runs on ${suite.platform} for a ${suite.subjects.join(" or ")} subject; this run is ${platform} with a ${subject.kind} subject`,
      cases,
    };
  });
}

/** The receipt of a suite this run could not start: one blocked verdict per requested journey. */
export const blockedReport = (entry: BlockedSuite) => ({
  suite: entry.suite,
  outcome: "blocked" as const,
  reason: entry.reason,
  cases: entry.cases.map((id) => ({ id, status: "blocked" as const, actual: entry.reason })),
});

export const tierOf = (value: string): Tier => {
  if (!(TIERS as readonly string[]).includes(value))
    throw new Error(`Unknown tier ${value}; use one of ${TIERS.join(", ")}`);
  return value as Tier;
};

export function journeysForTier(
  catalog: Catalog,
  tier: Tier,
  only?: readonly string[],
): readonly string[] {
  const rank = TIERS.indexOf(tier);
  const wanted = only?.length ? new Set(only) : null;
  const suiteCases = new Map(
    Object.entries(catalog.suites).map(([name, suite]) => [name, new Set(suite.cases)]),
  );
  const ids = catalog.journeys
    .filter((journey) => journey.status === "automated" || journey.status === "known-failing")
    .filter((journey) => TIERS.indexOf(journey.tier ?? "full") <= rank)
    .filter(
      (journey) =>
        !wanted ||
        wanted.has(journey.id) ||
        [...wanted].some((entry) => suiteCases.get(entry)?.has(journey.id)),
    )
    .map((journey) => journey.id);
  if (ids.length === 0)
    throw new Error(
      `No runnable journey has tier ${tier}${wanted ? ` among ${[...wanted].join(", ")}` : ""}`,
    );
  return ids;
}

export const suitesRunning = (
  catalog: Catalog,
  names: readonly string[],
  ids: readonly string[],
): string[] => names.filter((name) => catalog.suites[name]?.cases.some((id) => ids.includes(id)));

export function selectSuites(catalog: Catalog, request: PlanRequest): readonly PlannedSuite[] {
  const wanted = request.only?.length ? new Set(request.only) : null;
  const caseToSuite = new Map<string, string>();
  for (const [name, suite] of Object.entries(catalog.suites))
    for (const id of suite.cases) caseToSuite.set(id, name);
  const requestedSuites = wanted
    ? new Set(
        [...wanted]
          .map((entry) => (catalog.suites[entry] ? entry : caseToSuite.get(entry)))
          .filter(Boolean),
      )
    : null;
  const planned: PlannedSuite[] = [];
  for (const [name, suite] of Object.entries(catalog.suites)) {
    if (suite.platform !== request.platform) continue;
    if (!suite.subjects.includes(request.subject.kind)) continue;
    if (requestedSuites && !requestedSuites.has(name)) continue;
    if (selectedCases(catalog, name, request.subject, request.only).length === 0) continue;
    const retest = suite.cases.some((id) => request.retestFirst?.has(id));
    planned.push({ name, suite, priority: retest ? 0 : 1 });
  }
  return planned.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

/** The suites this run leaves out because they need a signed release, each with its reason. */
export function releaseOnlySuites(
  catalog: Catalog,
  request: PlanRequest,
): readonly { readonly name: string; readonly reason: string }[] {
  if (request.subject.kind !== "main") return [];
  const wanted = request.only?.length ? new Set(request.only) : null;
  return Object.entries(catalog.suites).flatMap(([name, suite]) =>
    suite.releaseOnly &&
    suite.platform === request.platform &&
    (!wanted || wanted.has(name) || suite.cases.some((id) => wanted.has(id)))
      ? [{ name, reason: suite.releaseOnly }]
      : [],
  );
}

export function shard(
  suites: readonly PlannedSuite[],
  count: number,
): readonly (readonly string[])[] {
  if (!Number.isInteger(count) || count < 1)
    throw new Error("Shard count must be a positive integer");
  const shards = Array.from({ length: Math.min(count, Math.max(suites.length, 1)) }, () => ({
    minutes: 0,
    names: [] as string[],
  }));
  const ordered = [...suites].sort(
    (a, b) =>
      a.priority - b.priority ||
      b.suite.budgetMinutes - a.suite.budgetMinutes ||
      a.name.localeCompare(b.name),
  );
  for (const planned of ordered) {
    const target = shards.reduce((best, current) =>
      current.minutes < best.minutes ? current : best,
    );
    target.minutes += planned.suite.budgetMinutes;
    target.names.push(planned.name);
  }
  return shards.map((entry) => entry.names).filter((names) => names.length > 0);
}

export interface VerificationJourney {
  readonly id: string;
  readonly platform: Platform;
  readonly triggers: readonly TriggerKind[];
  readonly budgetMinutes: number;
  readonly retry: { readonly maxAttempts: number; readonly backoffSeconds: number };
}

export interface VerificationProfile {
  readonly id: string;
  readonly version: string;
  readonly repo: string;
  readonly journeys: readonly VerificationJourney[];
}

export function profileFor(
  repo: string,
  name: string,
  suite: Suite,
  version: string,
): VerificationProfile {
  return {
    id: `subkit-journeys/${name}`,
    version,
    repo,
    journeys: [
      {
        id: name,
        platform: suite.platform,
        triggers: ["nightly", "release", "manual"],
        budgetMinutes: suite.budgetMinutes,
        retry: { maxAttempts: 2, backoffSeconds: 300 },
      },
    ],
  };
}
