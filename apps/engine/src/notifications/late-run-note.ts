import { latenessText } from "@shared/schedule-lateness.ts";
import { type SlackDecisionLocale, slackDecisionCopy } from "../chat/public/decision-copy.ts";
import type { Db } from "../db/index.ts";
import { type RunOccurrence, readRunOccurrences } from "../scheduler/public/missed-runs.ts";
import type { NotificationEvent } from "./matcher.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type LateRunSubject = { execution_ids: [string] } | { task_run_ids: [string] };

function uuidField(event: NotificationEvent, key: string): string | null {
  const value = event.payload?.[key];
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function lateRunSubject(event: NotificationEvent): LateRunSubject | null {
  if (event.type === "execution.succeeded") {
    const id = uuidField(event, "execution_id");
    return id ? { execution_ids: [id] } : null;
  }
  if (event.type === "task_run.result_ready") {
    const id = uuidField(event, "task_run_id");
    return id ? { task_run_ids: [id] } : null;
  }
  return null;
}

export function lateRunSentence(
  run: RunOccurrence | undefined,
  locale: SlackDecisionLocale,
): string | null {
  if (run?.state !== "ran_late" || !run.started_at) return null;
  return slackDecisionCopy(locale).ranLate(
    latenessText(run.planned_at, run.started_at, locale),
    run.reason_code === "computer_asleep",
    run.skipped_count,
  );
}

export type WorkspaceLanguage = (db: Db, tenant_id: string) => Promise<SlackDecisionLocale>;

export async function readLateRunNote(
  db: Db,
  event: NotificationEvent,
  workspaceLanguage: WorkspaceLanguage,
): Promise<string | null> {
  const subject = lateRunSubject(event);
  if (!subject) return null;
  const runId = "execution_ids" in subject ? subject.execution_ids[0] : subject.task_run_ids[0];
  const runs = await readRunOccurrences(db, event.tenant_id, subject);
  const run = runs.get(runId);
  if (!run) return null;
  return lateRunSentence(run, await workspaceLanguage(db, event.tenant_id));
}

interface NotedDelivery {
  text?: string;
  notification?: {
    severity: string;
    event_type: string;
    event_payload?: Record<string, unknown> | null;
  };
}

export function withLateRunNote<D extends NotedDelivery>(
  delivery: D,
  note: string | null,
  cardCarriesNote: boolean,
): D {
  if (!note) return delivery;
  const notification = delivery.notification
    ? {
        notification: {
          ...delivery.notification,
          event_payload: { ...(delivery.notification.event_payload ?? {}), late_run: note },
        },
      }
    : {};
  return {
    ...delivery,
    ...(cardCarriesNote ? {} : { text: delivery.text ? `${delivery.text}\n${note}` : note }),
    ...notification,
  };
}
