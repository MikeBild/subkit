import { IconButton } from "@ui/molecules/icon-button";
import {
  BookOpen,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  SquarePen,
} from "lucide-react";
import { ApiError } from "@/api/client";
import { absolute } from "@/app/links";
import { ActionMenu, Button, StatusBadge, StatusStrip } from "@/components/cockpit/patterns";
import { ModelErrorNotice } from "@/components/cockpit/patterns/model-error-notice";
import { useI18n } from "@/lib/i18n-context";
import type { ChatTurn } from "../hooks/turn";
import type { LiveStatus } from "../model/live-view";
import type { ConversationVisibility } from "../model/visibility";
import { ReadingColumn } from "./parts";
import { VisibilityBadge } from "./visibility-badge";

export const CHAT_LIST_ID = "chat-conversation-list";
export const CHAT_DETAILS_ID = "chat-details";

export function ConversationHead({
  headerText,
  badge,
  listOpen,
  onToggleList,
  onNew,
  playbook,
  detailsOpen,
  onToggleDetails,
  hasConversation,
  menuItems,
  visibility = null,
  summary = null,
  live = null,
}: {
  live?: { status: LiveStatus } | null;
  summary?: string | null;
  headerText: string;
  badge: { label: string; state: string } | null;
  listOpen: boolean;
  onToggleList: () => void;
  onNew: () => void;
  playbook: boolean;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  hasConversation: boolean;
  menuItems: Parameters<typeof ActionMenu>[0]["items"];
  visibility?: ConversationVisibility | null;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5" data-testid="chat-conversation-head">
      <IconButton
        label={t(listOpen ? "chat.list.close" : "chat.list.open")}
        aria-expanded={listOpen}
        onClick={onToggleList}
        data-testid="conversation-list-trigger"
      >
        {listOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
      </IconButton>
      {listOpen ? null : (
        <IconButton label={t("chat.new")} onClick={onNew} data-testid="chat-bar-new">
          <SquarePen />
        </IconButton>
      )}
      <span className="ml-1 flex min-w-0 flex-1 flex-col">
        <span
          className="truncate text-sm font-semibold"
          data-testid="chat-title"
          title={headerText}
        >
          {headerText}
        </span>
        {summary ? (
          <span
            className="truncate text-xs text-muted-foreground"
            title={summary}
            data-testid="chat-summary"
          >
            {summary}
          </span>
        ) : null}
      </span>
      {hasConversation && badge ? (
        <span className="hidden sm:inline-flex">
          <StatusBadge state={badge.state} label={badge.label} testId="chat-status" />
        </span>
      ) : null}
      {hasConversation && visibility ? (
        <span className="hidden sm:inline-flex">
          <VisibilityBadge visibility={visibility} />
        </span>
      ) : null}
      {live && !detailsOpen ? (
        <Button
          size="sm"
          variant="outline"
          aria-label={t("chat.live.open")}
          onClick={onToggleDetails}
          data-testid="chat-live-chip"
        >
          <Globe className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">{t(`chat.live.status.${live.status}`)}</span>
        </Button>
      ) : null}
      <IconButton
        label={t(playbook ? "chat.playbook.title" : "chat.details.toggle")}
        data-testid="chat-context-toggle"
        aria-expanded={detailsOpen}
        disabled={!hasConversation}
        onClick={onToggleDetails}
      >
        {playbook ? <BookOpen /> : <PanelRight />}
      </IconButton>
      {menuItems.length > 0 ? (
        <ActionMenu items={menuItems} alwaysMenu quiet testId="chat-menu" />
      ) : null}
    </div>
  );
}

export function TurnErrors({
  turn,
  busy,
  questionOpen,
}: {
  turn: ChatTurn;
  busy: boolean;
  questionOpen: boolean;
}) {
  const { t } = useI18n();
  const {
    send,
    sendError,
    turnFailure,
    failureCause,
    failureCode,
    failureRemedy,
    turnFailureMessage,
    retryTurn,
    decide,
  } = turn;
  const secret = sendError instanceof ApiError && sendError.code === "pending_elicitation_secret";
  const blocked =
    secret || (sendError instanceof ApiError && sendError.code === "pending_elicitation_blocked");
  const action = blocked ? undefined : failureRemedy ? (
    <Button asChild variant="outline">
      <a href={absolute(failureRemedy.href)} data-testid="chat-error-remedy">
        {t(failureRemedy.labelKey)}
      </a>
    </Button>
  ) : (
    <Button
      variant="outline"
      disabled={busy}
      onClick={() => void retryTurn()}
      data-testid="chat-error-retry"
    >
      {t("chat.retryCheck")}
    </Button>
  );
  return (
    <>
      {(send.error || turnFailure) && !(blocked && questionOpen) && (
        <ReadingColumn className="pb-3">
          {failureCause && !blocked ? (
            <ModelErrorNotice
              cause={failureCause}
              code={failureCode ?? failureCause.kind}
              detail={[t("chat.failedKept"), turnFailureMessage].filter(Boolean).join(" ")}
              actions={action}
              testId="chat-error"
            />
          ) : (
            <StatusStrip
              tone={blocked ? "accent" : "error"}
              testId="chat-error"
              line={
                blocked
                  ? t(secret ? "chat.form.secretOnly" : "chat.text.blocked")
                  : t("chat.failed")
              }
              help={
                blocked
                  ? undefined
                  : [t("chat.failedDescription"), t("chat.retryManual"), turnFailureMessage]
                      .filter(Boolean)
                      .join(" ")
              }
              action={action}
            />
          )}
        </ReadingColumn>
      )}

      {decide.isError && !questionOpen && (
        <ReadingColumn className="pb-3">
          <StatusStrip tone="error" testId="chat-decision-error" line={t("chat.decision.failed")} />
        </ReadingColumn>
      )}
    </>
  );
}
