import type { SourceTask } from "./source-tasks";

export const TELEGRAM_OFFER_DONE = "done";

type ScheduledTask = Pick<SourceTask, "id" | "source_message_id"> & {
  readonly schedule_cron?: string | null;
  readonly schedule_run_at?: string | null;
};

export function telegramOfferTask(
  tasks: readonly ScheduledTask[],
  stored: string | null,
): { id: string; messageId: string } | null {
  if (stored === TELEGRAM_OFFER_DONE) return null;
  const scheduled = tasks.find(
    (task) => task.source_message_id && (task.schedule_cron || task.schedule_run_at),
  );
  if (!scheduled?.source_message_id || (stored !== null && stored !== scheduled.id)) return null;
  return { id: scheduled.id, messageId: scheduled.source_message_id };
}
