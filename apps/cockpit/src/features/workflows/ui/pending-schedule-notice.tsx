import type { components } from "@cli-core/engine-api/openapi";
import { StatusStrip } from "@ui/molecules/status-strip";
import { absolute, conversationHref } from "@/app/links";
import { Button } from "@/components/cockpit/patterns";
import { useOpenConversationFor } from "@/features/chat";
import { cronWords } from "@/features/workflows/model/cron-words";
import { LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

type PendingSchedule = components["schemas"]["PendingSchedule"];

export function usePendingScheduleText(record: Record<string, unknown>): string | null {
  const { t, locale } = useI18n();
  const pending = (record.pending_schedule ?? null) as PendingSchedule | null;
  if (!pending) return null;
  return t(
    record.current_version_id
      ? "workflowSchedule.waiting.changed"
      : "workflowSchedule.waiting.first",
    { rhythm: cronWords(pending.cron, t, LOCALE_TAGS[locale]) },
  );
}

export function PendingScheduleNotice({
  workflowId,
  record,
  canChat,
}: {
  workflowId: string;
  record: Record<string, unknown>;
  canChat: boolean;
}) {
  const { t } = useI18n();
  const text = usePendingScheduleText(record);
  const conversationId = useOpenConversationFor(workflowId, canChat && text !== null, true);
  if (!text) return null;
  return (
    <div data-testid="workflow-pending-schedule">
      <StatusStrip
        tone="warning"
        className="mb-0"
        action={
          conversationId ? (
            <Button size="sm" variant="outline" asChild>
              <a
                href={absolute(conversationHref(conversationId))}
                data-testid="workflow-pending-schedule-open"
              >
                {t("workflowSchedule.waiting.open")}
              </a>
            </Button>
          ) : undefined
        }
      >
        <span>{text}</span>
      </StatusStrip>
    </div>
  );
}
