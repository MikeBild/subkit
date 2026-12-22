import { readWorkflowState } from "../../workflow-state/index.ts";
import { NOTIFY_ONCE_STEP_DEFAULT_TTL_DAYS, type NotifyOnceStep } from "../../workflows/index.ts";
import { SYSTEM_CLOCK } from "../clock.ts";
import {
  addNotifyOncePending,
  NOTIFY_ONCE_PENDING_SCOPE,
  NOTIFY_ONCE_UNKEYED,
  notifyOnceLedgerKey,
  readNotifyOnceLedger,
  selectNotifyOnce,
} from "../core/notify-once.ts";
import { resolveScopeForJsonata } from "../jsonata-bindings.ts";
import { resolveValuePath } from "../selectors.ts";
import type { StepResult, StepRunContext, StepWarning } from "../types.ts";

export async function runNotifyOnceStep(p: {
  ctx: StepRunContext;
  step: NotifyOnceStep;
  scope: Record<string, unknown>;
}): Promise<StepResult> {
  const clock = p.ctx.clock ?? SYSTEM_CLOCK;
  const start = clock.now();
  const elapsed = () => Math.max(0, clock.now() - start);
  const resolved = await resolveScopeForJsonata(p.ctx.db, p.ctx.tenant_id, p.scope, p.ctx.signal);
  const items = resolveValuePath(resolved, p.step.items_from);
  if (!Array.isArray(items)) {
    return {
      status: "failed",
      retry_count: 0,
      duration_ms: elapsed(),
      error: {
        code: "notify_once_items_missing",
        message: `notify_once items_from \`${p.step.items_from}\` is not a list; point it at an earlier step's list of items (step outputs sit at \`<step_id>.data\`)`,
      },
    };
  }
  const ttlDays = p.step.ttl_days ?? NOTIFY_ONCE_STEP_DEFAULT_TTL_DAYS;
  const row = await readWorkflowState(
    p.ctx.db,
    p.ctx.tenant_id,
    p.ctx.workflow_id,
    notifyOnceLedgerKey(p.step.id),
  );
  const selection = selectNotifyOnce({
    items,
    key: p.step.key,
    ledger: readNotifyOnceLedger(row?.value),
    now: new Date(clock.now()),
    ttl_days: ttlDays,
  });
  p.scope[NOTIFY_ONCE_PENDING_SCOPE] = addNotifyOncePending(
    p.scope[NOTIFY_ONCE_PENDING_SCOPE],
    p.step.commit_after,
    { step_id: p.step.id, keys: selection.keys, ttl_days: ttlDays },
  );
  const warnings: StepWarning[] =
    selection.unkeyed > 0
      ? [
          {
            code: NOTIFY_ONCE_UNKEYED,
            identifier: p.step.id,
            message: `${selection.unkeyed} item(s) had no ${p.step.key ? `\`${p.step.key}\`` : "id, url or link"} and were left out, because they cannot be recognized on the next run.`,
            details: { unkeyed: selection.unkeyed },
          },
        ]
      : [];
  return {
    status: "succeeded",
    output: {
      items: selection.items,
      new_count: selection.items.length,
      already_sent: selection.already_sent,
      unkeyed: selection.unkeyed,
    },
    retry_count: 0,
    duration_ms: elapsed(),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
