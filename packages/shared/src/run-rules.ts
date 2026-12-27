export type RunRuleState = "confirmed" | "asks_again";

export type AskAgainReason =
  | { readonly kind: "new_write" | "new_read"; readonly target: string }
  | { readonly kind: "model_call" }
  | { readonly kind: "new_version"; readonly version: number | null }
  | { readonly kind: "expired" }
  | { readonly kind: "used_up" };

export interface RunRule {
  readonly rule_id: string;
  readonly workflow_id: string;
  readonly workflow_name: string;
  readonly version: number | null;
  readonly state: RunRuleState;
  readonly confirmed_by: string | null;
  readonly since: string | null;
  readonly until: string | null;
  readonly max_runs: number | null;
  readonly remaining_runs: number | null;
  readonly reads: string[];
  readonly writes: string[];
  readonly targets: string[];
  readonly reasons: AskAgainReason[];
}

interface RunEffect {
  readonly step_id: string;
  readonly effect: string;
  readonly target: string | null;
}

export interface RunManifest {
  readonly effects: readonly RunEffect[];
  readonly model_calls?: readonly unknown[] | undefined;
}

export interface RunSummary {
  readonly state: string;
  readonly ready_for_new_run: boolean;
  readonly authority_id: string | null;
  readonly valid_from: string | null;
  readonly version: number | null;
  readonly valid_until: string | null;
  readonly max_runs: number | null;
  readonly remaining_runs: number | null;
}

export interface RunRecord {
  readonly id: string;
  readonly created_by: string;
  readonly effect_manifest: unknown;
  readonly target_constraints: unknown;
}

const WRITES = new Set(["write", "destructive", "unknown"]);
const unique = (values: readonly string[]) => [...new Set(values)];
const where = (effect: RunEffect) => effect.target ?? effect.step_id;

export function asRunManifest(value: unknown): RunManifest {
  const effects = (value as { effects?: unknown } | null)?.effects;
  const model_calls = (value as { model_calls?: unknown } | null)?.model_calls;
  return {
    effects: Array.isArray(effects)
      ? effects.flatMap((effect): RunEffect[] =>
          effect && typeof effect === "object" && typeof effect.step_id === "string"
            ? [
                {
                  step_id: effect.step_id,
                  effect: String(effect.effect),
                  target: typeof effect.target === "string" ? effect.target : null,
                },
              ]
            : [],
        )
      : [],
    ...(Array.isArray(model_calls) ? { model_calls } : {}),
  };
}

function targetList(value: unknown): string[] {
  const targets = (value as { targets?: unknown } | null)?.targets;
  return Array.isArray(targets)
    ? targets.filter((target): target is string => typeof target === "string")
    : [];
}

export function coveredEffects(
  manifest: RunManifest,
  constraints: unknown,
): { reads: string[]; writes: string[]; targets: string[] } {
  return {
    reads: unique(manifest.effects.filter((e) => !WRITES.has(e.effect)).map(where)),
    writes: unique(manifest.effects.filter((e) => WRITES.has(e.effect)).map(where)),
    targets: unique(targetList(constraints)),
  };
}

export function askAgainReasons(
  approved: RunManifest,
  current: RunManifest | null,
  summary: Pick<RunSummary, "state"> & Partial<RunSummary>,
  currentVersion: number | null,
): AskAgainReason[] {
  if (summary.state === "expired") return [{ kind: "expired" }];
  if (summary.state === "exhausted") return [{ kind: "used_up" }];
  const before = coveredEffects(approved, null);
  const after = current ? coveredEffects(current, null) : { reads: [], writes: [] };
  const reasons: AskAgainReason[] = [
    ...after.writes
      .filter((target) => !before.writes.includes(target))
      .map((target) => ({ kind: "new_write" as const, target })),
    ...after.reads
      .filter((target) => !before.reads.includes(target) && !before.writes.includes(target))
      .map((target) => ({ kind: "new_read" as const, target })),
    ...((current?.model_calls?.length ?? 0) > (approved.model_calls?.length ?? 0)
      ? [{ kind: "model_call" as const }]
      : []),
  ];
  return reasons.length > 0 ? reasons : [{ kind: "new_version", version: currentVersion }];
}

const LISTED_WHEN_WAITING = new Set([
  "approved",
  "not_yet_valid",
  "expired",
  "exhausted",
  "superseded",
  "invalidated",
  "unavailable",
]);

export function runRuleFor(input: {
  readonly summary: RunSummary | null;
  readonly record: RunRecord | null;
  readonly workflow: { id: string; name: string; current_version: number | null };
  readonly people: ReadonlyMap<string, string>;
  readonly current: RunManifest | null;
}): RunRule | null {
  const { summary, record, workflow } = input;
  if (!summary?.authority_id || !record || record.id !== summary.authority_id) return null;
  if (!summary.ready_for_new_run && !LISTED_WHEN_WAITING.has(summary.state)) return null;
  const approved = asRunManifest(record.effect_manifest);
  const covered = coveredEffects(approved, record.target_constraints);
  return {
    rule_id: summary.authority_id,
    workflow_id: workflow.id,
    workflow_name: workflow.name,
    version: summary.version,
    state: summary.ready_for_new_run ? "confirmed" : "asks_again",
    confirmed_by: input.people.get(record.created_by) ?? null,
    since: summary.valid_from,
    until: summary.valid_until,
    max_runs: summary.max_runs,
    remaining_runs: summary.remaining_runs,
    ...covered,
    reasons: summary.ready_for_new_run
      ? []
      : askAgainReasons(approved, input.current, summary, workflow.current_version),
  };
}
