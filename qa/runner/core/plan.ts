import type { Catalog, Platform, Suite } from "./catalog.ts";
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

const runnableCases = (catalog: Catalog, suite: Suite): readonly string[] => {
  const status = new Map(catalog.journeys.map((journey) => [journey.id, journey.status]));
  return suite.cases.filter((id) => {
    const state = status.get(id);
    return state === "automated" || state === "known-failing";
  });
};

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
    if (runnableCases(catalog, suite).length === 0) continue;
    const retest = suite.cases.some((id) => request.retestFirst?.has(id));
    planned.push({ name, suite, priority: retest ? 0 : 1 });
  }
  return planned.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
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
