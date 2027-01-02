export const SURFACES = [
  "desktop",
  "cli",
  "clipper",
  "mcp",
  "http",
  "cockpit",
  "channels",
] as const;
export type Surface = (typeof SURFACES)[number];

export const PLATFORMS = ["linux-x64", "macos-arm64"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type SubjectKind = "main" | "release";
export const SUITE_KINDS = ["receipt", "launcher", "desktop", "clipper", "playwright"] as const;
export type SuiteKind = (typeof SUITE_KINDS)[number];
export type JourneyStatus = "automated" | "spec-only" | "known-failing" | "blocked";
export type Severity = "critical" | "major" | "minor";
export const TIERS = ["smoke", "regression", "full"] as const;
export type Tier = (typeof TIERS)[number];

export interface SourceRef {
  readonly path: string;
  readonly line?: number;
}

export interface Journey {
  readonly id: string;
  readonly surface: Surface;
  readonly status: JourneyStatus;
  readonly persona?: string;
  readonly goal?: string;
  readonly given?: string;
  readonly action?: string;
  readonly expected?: string;
  readonly readback?: string;
  readonly channel?: string;
  readonly criteria?: readonly string[];
  readonly source?: SourceRef;
  readonly suite?: string;
  readonly severity?: Severity;
  readonly tier?: Tier;
  readonly issue?: number;
  readonly reason?: string;
  readonly releaseTarget?: { readonly tag: string; readonly commit: string };
}

export interface Suite {
  readonly kind: SuiteKind;
  readonly platform: Platform;
  readonly command: readonly string[];
  readonly budgetMinutes: number;
  readonly subjects: readonly SubjectKind[];
  /** Why the suite is never planned for a main subject. */
  readonly releaseOnly?: string;
  readonly cases: readonly string[];
  readonly browser?: boolean;
  readonly requiredFiles?: readonly string[];
  readonly cleanupReceipt?: boolean;
}

export interface Catalog {
  readonly schemaVersion: 1;
  readonly product: string;
  readonly suites: Readonly<Record<string, Suite>>;
  readonly journeys: readonly Journey[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,159}$/;

const fail = (message: string): never => {
  throw new Error(`Invalid catalog: ${message}`);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const oneOf = <T extends string>(value: unknown, options: readonly T[], at: string): T =>
  options.includes(value as T) ? (value as T) : fail(`${at} must be one of ${options.join(", ")}`);

export function parseCatalog(raw: unknown): Catalog {
  if (!isRecord(raw) || raw.schemaVersion !== 1) fail("schemaVersion must be 1");
  const data = raw as Record<string, unknown>;
  if (typeof data.product !== "string") fail("product is required");
  if (!isRecord(data.suites) || !Array.isArray(data.journeys))
    fail("suites and journeys are required");
  const suites = data.suites as Record<string, Suite>;
  for (const [name, suite] of Object.entries(suites)) {
    if (!ID.test(name)) fail(`suite name ${name}`);
    oneOf(suite.kind, SUITE_KINDS, `${name}.kind`);
    oneOf(suite.platform, PLATFORMS, `${name}.platform`);
    if (!Array.isArray(suite.command) || suite.command.length === 0) fail(`${name}.command`);
    if (
      !Number.isInteger(suite.budgetMinutes) ||
      suite.budgetMinutes < 1 ||
      suite.budgetMinutes > 480
    )
      fail(`${name}.budgetMinutes`);
    if (!Array.isArray(suite.subjects) || suite.subjects.length === 0) fail(`${name}.subjects`);
    for (const kind of suite.subjects)
      oneOf(kind, ["main", "release"] as const, `${name}.subjects`);
    if (
      suite.releaseOnly !== undefined &&
      (typeof suite.releaseOnly !== "string" ||
        !suite.releaseOnly.trim() ||
        suite.subjects.includes("main"))
    )
      fail(`${name}.releaseOnly needs a reason and a suite without the main subject`);
    if (!Array.isArray(suite.cases)) fail(`${name}.cases`);
  }
  const seen = new Set<string>();
  const journeys = data.journeys as Journey[];
  for (const journey of journeys) {
    if (!isRecord(journey) || typeof journey.id !== "string" || !ID.test(journey.id))
      fail(`journey id ${String((journey as { id?: unknown })?.id)}`);
    if (seen.has(journey.id)) fail(`duplicate journey ${journey.id}`);
    seen.add(journey.id);
    oneOf(journey.surface, SURFACES, `${journey.id}.surface`);
    oneOf(
      journey.status,
      ["automated", "spec-only", "known-failing", "blocked"] as const,
      `${journey.id}.status`,
    );
    if (journey.severity)
      oneOf(journey.severity, ["critical", "major", "minor"] as const, `${journey.id}.severity`);
    if (journey.tier !== undefined) oneOf(journey.tier, TIERS, `${journey.id}.tier`);
    if (journey.releaseTarget !== undefined) {
      const target = journey.releaseTarget;
      if (
        !isRecord(target) ||
        typeof target.tag !== "string" ||
        !/^v\d+\.\d+\.\d+$/.test(target.tag) ||
        typeof target.commit !== "string" ||
        !/^[a-f0-9]{40}$/.test(target.commit)
      )
        fail(`${journey.id}.releaseTarget`);
    }
    const runnable = journey.status === "automated" || journey.status === "known-failing";
    if (runnable && !(journey.suite && suites[journey.suite]))
      fail(`${journey.id} needs an existing suite`);
    if (journey.suite && !suites[journey.suite]?.cases.includes(journey.id))
      fail(`${journey.id} is not listed in suite ${journey.suite}`);
    if (
      journey.status === "known-failing" &&
      !(Number.isInteger(journey.issue) && Number(journey.issue) > 0)
    )
      fail(
        `${journey.id} is known-failing and needs issue, the number of the GitHub issue that tracks its defect`,
      );
  }
  return data as unknown as Catalog;
}

export const journeyIndex = (catalog: Catalog): ReadonlyMap<string, Journey> =>
  new Map(catalog.journeys.map((journey) => [journey.id, journey]));
