import { Button, ChatCard } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import type { ExpiredRequest } from "../model/expired-request";

export function ChatExpiredRequestCard({
  request,
  busy,
  onAskAgain,
  testId,
}: {
  request: ExpiredRequest;
  busy: boolean;
  onAskAgain: (request: ExpiredRequest) => void;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <ChatCard
      testId={testId}
      title={request.question ?? t("chat.askAgain.title")}
      line={t("chat.askAgain.expired")}
      action={
        <Button disabled={busy} onClick={() => onAskAgain(request)} data-testid={`${testId}-ask`}>
          {t("chat.askAgain.action")}
        </Button>
      }
    />
  );
}
