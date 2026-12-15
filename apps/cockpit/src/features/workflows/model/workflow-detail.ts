import type { components } from "@cli-core/engine-api/openapi";
import { workflowSectionAnchor } from "@/app/links";
import { RUNS_FILTER_KEYS } from "@/features/runs";
import { formatDuration } from "./workflow-steps";

type ExecutionStep = components["schemas"]["ExecutionStep"];
type ExecutionListItem = components["schemas"]["ExecutionListItem"];
export type AuthorityEnvironments =
  components["schemas"]["WorkflowDetail"]["authority_environments"];
type AuthorityEnvironment = AuthorityEnvironments["prod"];
export type RunEnvironment = "dev" | "prod";

export const DETAIL_RUNS = 10;
export const AVERAGE_RUNS = 5;

export interface ConfirmedRun {
  environment: RunEnvironment;
  versionId: string;
  version: number | null;
}

export function confirmedRun(
  environments: AuthorityEnvironments | undefined,
  currentVersionId: string | null,
): ConfirmedRun | null {
  for (const environment of ["prod", "dev"] as const) {
    const entry = environments?.[environment];
    if (!entry?.ready_for_new_run || !entry.workflow_version_id) continue;
    if (entry.workflow_version_id !== currentVersionId) continue;
    return { environment, versionId: entry.workflow_version_id, version: entry.version };
  }
  return null;
}

export function runEnvironmentOf(
  environments: AuthorityEnvironments | undefined,
  currentVersionId: string | null,
): RunEnvironment | null {
  return confirmedRun(environments, currentVersionId)?.environment ?? null;
}

export function configuredEnvironmentOf(
  environments: AuthorityEnvironments | undefined,
  currentVersionId: string | null,
  scheduled: RunEnvironment | null | undefined,
): RunEnvironment | null {
  return runEnvironmentOf(environments, currentVersionId) ?? scheduled ?? null;
}

export type ChannelState = "on" | "off" | "waiting";

export function channelState(enabled: boolean, approved: boolean): ChannelState {
  if (!enabled) return "off";
  return approved ? "on" : "waiting";
}

export function authorityKey(
  entry: AuthorityEnvironment,
):
  | "wfc.authority.none"
  | "wfc.authority.untilRevoked"
  | "wfc.authority.approved"
  | "wfc.authority.lapsed" {
  if (entry === null) return "wfc.authority.none";
  if (entry.state !== "approved") return "wfc.authority.lapsed";
  return entry.valid_until === null && entry.max_runs === null
    ? "wfc.authority.untilRevoked"
    : "wfc.authority.approved";
}

export function runDurationMs(run: Pick<ExecutionListItem, "started_at" | "finished_at">) {
  if (!run.started_at || !run.finished_at) return null;
  const ms = new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export function averageMs(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  if (known.length === 0) return null;
  return Math.round(known.reduce((sum, value) => sum + value, 0) / known.length);
}

export function stepAverages(
  runs: readonly (readonly Pick<ExecutionStep, "step_key" | "duration_ms">[])[],
): ReadonlyMap<string, string> {
  const durations = new Map<string, (number | null)[]>();
  for (const steps of runs) {
    for (const step of steps) {
      durations.set(step.step_key, [...(durations.get(step.step_key) ?? []), step.duration_ms]);
    }
  }
  const out = new Map<string, string>();
  for (const [key, values] of durations) {
    const average = averageMs(values);
    if (average !== null) out.set(key, `Ø ${formatDuration(average)}`);
  }
  return out;
}

export function latestResultValue(input: {
  steps: readonly Pick<ExecutionStep, "output_preview" | "result_preview" | "status">[];
  markdown: string | null;
}): unknown {
  const last = [...input.steps].reverse().find((step) => step.status !== "skipped");
  if (last?.output_preview !== undefined && last.output_preview !== null)
    return last.output_preview;
  return input.markdown ?? last?.result_preview ?? null;
}

const FULL_PAGE_SECTIONS: ReadonlySet<string> = new Set(
  (["build", "approvals"] as const).map((section) => workflowSectionAnchor(section)),
);

const OVERLAY_PARAMS: ReadonlySet<string> = new Set(["runs", "review", ...RUNS_FILTER_KEYS]);

export function opensFullWorkflowPage(location: { search: string; hash: string }): boolean {
  const ownParams = [...new URLSearchParams(location.search).keys()].filter(
    (key) => !OVERLAY_PARAMS.has(key),
  );
  return ownParams.length > 0 || FULL_PAGE_SECTIONS.has(location.hash.replace(/^#/, ""));
}
