import type { HandoverChoice } from "@shared/device/handover-card.ts";
import { useContext } from "react";
import { Button, ChatCard, Spinner } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { useNow } from "@/lib/use-now";
import { HandoverPageContext } from "../hooks/handover-page";
import type { ChatChoice, ChatHandover, ChoiceAnswer } from "../model/choice";
import type { DecisionFailure } from "../model/decision-failure";
import { type HandoverPageState, pageMayReload } from "../model/handover-page";
import { hostOf } from "../model/live-view";
import { DecisionFailureNotice } from "./decision-failure-notice";
import { TakeoverView } from "./takeover-view";

const PAGE_NOTE: Partial<Record<HandoverPageState, TranslationKey>> = {
  ended: "chat.handover.page.ended",
  offline: "chat.handover.page.offline",
  failed: "chat.handover.page.failed",
};

export function ChatHandoverCard({
  choice,
  handover,
  busy,
  locked = false,
  error,
  onAnswer,
  testId,
}: {
  choice: ChatChoice;
  handover: ChatHandover;
  busy: boolean;
  locked?: boolean;
  error: DecisionFailure | false;
  onAnswer: (id: string, answer: ChoiceAnswer) => void;
  testId: string;
}) {
  const { t, dateTime } = useI18n();
  const page = useContext(HandoverPageContext);
  const now = useNow();
  const expired = Date.parse(choice.expiresAt) <= now;
  const disabled = busy || locked || expired;
  const answer = (value: HandoverChoice) => onAnswer(choice.id, { kind: "one", value });
  const host = hostOf(handover.website);
  const showing = page?.state === "opening" || page?.state === "open";
  const note = page ? PAGE_NOTE[page.state] : undefined;
  const openable = page !== null && !showing;
  return (
    <ChatCard
      testId={testId}
      title={t("chat.handover.title")}
      line={
        <span className="block text-foreground" data-testid={`${testId}-reason`}>
          {choice.question}
        </span>
      }
      facts={host ? [{ label: t("chat.handover.website"), value: host }] : []}
      secondary={
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={() => answer("stopped")}
          data-testid={`${testId}-stop`}
        >
          {t("chat.live.stop")}
        </Button>
      }
      action={
        <>
          <Button
            variant="outline"
            disabled={disabled}
            onClick={() => answer("continue_without")}
            data-testid={`${testId}-without`}
          >
            {t("chat.handover.without")}
          </Button>
          <Button
            variant={openable ? "outline" : "default"}
            disabled={disabled}
            onClick={() => answer("handed_back")}
            data-testid={`${testId}-done`}
          >
            {busy ? <Spinner aria-hidden="true" aria-label={undefined} /> : null}
            {t(busy ? "chat.decision.processing" : "chat.live.handBack")}
          </Button>
        </>
      }
    >
      {page?.takeover ? (
        <TakeoverView {...page.takeover} />
      ) : page?.state === "opening" ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
          data-testid={`${testId}-opening`}
        >
          <Spinner aria-hidden="true" aria-label={undefined} />
          {t("chat.takeover.loading")}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="text-sm" data-testid={`${testId}-page-note`}>
          {t(note)}
        </p>
      ) : null}
      {openable ? (
        <Button
          className="justify-self-start self-start"
          disabled={disabled}
          onClick={page.open}
          data-testid={`${testId}-open`}
        >
          {t("chat.handover.open")}
        </Button>
      ) : null}
      {openable && pageMayReload(handover.askedAt, now) ? (
        <p className="text-sm text-muted-foreground" data-testid={`${testId}-reload-note`}>
          {t("chat.handover.reload")}
        </p>
      ) : null}
      {page?.state === "open" ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={page.close}
          data-testid={`${testId}-close`}
        >
          {t("chat.handover.close")}
        </Button>
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid={`${testId}-waits`}>
        {expired
          ? t("chat.decision.expired")
          : handover.limited
            ? t("chat.handover.until", { time: dateTime(choice.expiresAt) })
            : t(
                handover.capability === "browser"
                  ? "chat.handover.waits"
                  : "chat.handover.waitsApp",
              )}
      </p>
      {error ? <DecisionFailureNotice failure={error} /> : null}
    </ChatCard>
  );
}
