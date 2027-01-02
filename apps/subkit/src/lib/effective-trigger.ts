import type { components } from "@cli-core/engine-api/openapi.d.ts";

type EffectiveTrigger = components["schemas"]["EffectiveTrigger"];
type PendingSchedule = components["schemas"]["PendingSchedule"];
type ScheduleBinding = components["schemas"]["WorkflowScheduleBinding"];

export interface TriggerFields {
  effective_trigger?: EffectiveTrigger | null;
  schedule?: ScheduleBinding | null;
  pending_schedule?: PendingSchedule | null;
  webhooks_active?: number;
}

export function effectiveTriggerLabel(item: TriggerFields): string {
  const pending = item.pending_schedule;
  if (!pending) return boundTriggerLabel(item);
  const waiting = `schedule ${pending.cron} ${pending.timezone} (waits for the first confirmation)`;
  if (item.effective_trigger?.state === "activation_required" && !item.schedule) return waiting;
  return `${boundTriggerLabel(item)}; changed ${waiting.replace("the first ", "")}`;
}

function boundTriggerLabel(item: TriggerFields): string {
  const t = item.effective_trigger;
  if (!t) return "request";
  if (t.state === "declared_unbound") return `${t.kind} declared, not bound`;
  if (t.kind === "schedule") {
    const s = item.schedule;
    const when = s ? ` ${s.cron} ${s.timezone}` : "";
    const suffix = t.state === "active" ? "" : ` (${t.state})`;
    return `schedule${when}${suffix}`;
  }
  if (t.kind === "webhook") return `webhook (${item.webhooks_active ?? 0} active)`;
  return "request";
}
