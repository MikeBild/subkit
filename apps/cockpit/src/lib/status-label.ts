import { type RunRecord, runWasHeld, runWasTrial } from "@ui/lib/run-history";
import type { TranslationKey } from "./i18n";

const STATUS_KEYS: Partial<Record<string, TranslationKey>> = {
  active: "status.active",
  invited: "status.invited",
  awaiting_input: "status.v.you",
  result_ready: "status.v.you",
  sleeping: "status.v.service",
  stale: "status.v.stopped",
  committed: "status.committed",
  abandoned: "status.v.stopped",
  pending: "status.pending",
  queued: "status.v.preparing",
  waiting_budget: "status.v.service",
  running: "status.v.running",
  completed: "status.v.done",
  succeeded: "status.v.done",
  failed: "status.v.failed",
  cancelled: "status.v.stopped",
  aborted: "status.v.stopped",
  timed_out: "status.v.failed",
  waiting_for_mcp_task: "status.v.service",
  waiting_for_device: "status.v.service",
  uncertain: "status.uncertain",
  approved: "status.approved",
  rejected: "status.rejected",
  proposed: "status.proposed",
  applied: "status.applied",
  superseded: "status.superseded",
  inapplicable: "status.inapplicable",
  draft: "status.draft",
  archived: "status.archived",
  enabled: "status.enabled",
  disabled: "status.disabled",
  inactive: "status.inactive",
  ok: "connectors.healthState.ok",
  degraded: "connectors.healthState.degraded",
  needs_update: "connectors.healthState.needsUpdate",
  needs_reauth: "connectors.healthState.needsReauth",
  needs_attention: "connectors.healthState.needsAttention",
  processing: "status.processing",
  error: "status.error",
  uploading: "status.uploading",
  scanning: "status.scanning",
  ready: "status.ready",
  expired: "status.expired",
  debug: "status.debug",
  info: "status.info",
  warn: "status.warn",
  critical: "status.critical",
  clean: "status.clean",
  infected: "status.infected",
  noop: "status.notScanned",
  timeout: "status.v.failed",
};

export function statusLabel(translate: (key: TranslationKey) => string, value: string): string {
  const key = STATUS_KEYS[value.toLowerCase()];
  return translate(key ?? "status.unknown");
}

export function runStateLabel(translate: (key: TranslationKey) => string, run: RunRecord): string {
  if (runWasHeld(run)) return translate("runs.list.held");
  if (runWasTrial(run) && run.status === "succeeded") return translate("runs.list.trial");
  return run.status === "succeeded"
    ? translate("status.succeeded")
    : statusLabel(translate, run.status);
}
