import { IconButton } from "@ui/molecules/icon-button";
import { BookOpen, PanelRight } from "lucide-react";
import { ApiError } from "@/api/client";
import { absolute } from "@/app/links";
import { ActionMenu, Button, StatusBadge, StatusStrip } from "@/components/cockpit/patterns";
import { ModelErrorNotice } from "@/components/cockpit/patterns/model-error-notice";
import { useI18n } from "@/lib/i18n-context";
import type { ChatTurn } from "../hooks/turn";
import { chatContextControlsTarget } from "../hooks/workspace";
import type { ConversationVisibility } from "../model/visibility";
import { ReadingColumn } from "./parts";
import { VisibilityBadge } from "./visibility-badge";

export function ConversationHead({
  headerText,
  badge,
  listOpen,
  onToggleList,
  playbook,
  contextToggle,
  contextOpen,
  setContextOpen,
  hasConversation,
  menuItems,
  visibility = null,
  summary = null,
}: {
  summary?: string | null;
  headerText: string;
  badge: { label: string; state: string } | null;
  listOpen: boolean;
  onToggleList: () => void;
  playbook: boolean;
  contextToggle: React.RefObject<HTMLButtonElement | null>;
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  hasConversation: boolean;
  menuItems: Parameters<typeof ActionMenu>[0]["items"];
  visibility?: ConversationVisibility | null;
}) {
  const { t } = useI18n();
  return (
    <div className="py-3 md:pt-6 md:pb-0" data-testid="chat-conversation-head">
      <div className="flex min-h-10 items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate text-sm font-semibold"
          data-testid="chat-title"
          title={headerText}
        >
          {headerText}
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
        <Button
          variant="ghost"
          className="md:hidden"
          aria-expanded={listOpen}
          aria-controls="chat-conversation-list"
          onClick={onToggleList}
          data-testid="conversation-list-trigger"
        >
          {t("chat.conversations")}
        </Button>
        <IconButton
          label={t(playbook ? "chat.playbook.title" : "chat.toggleContext")}
          size="icon"
          ref={contextToggle}
          data-testid="chat-context-toggle"
          aria-expanded={contextOpen}
          aria-controls={chatContextControlsTarget(contextOpen, hasConversation)}
          disabled={!hasConversation}
          onClick={() => setContextOpen(!contextOpen)}
        >
          {playbook ? <BookOpen /> : <PanelRight />}
        </IconButton>
        {menuItems.length > 0 ? <ActionMenu items={menuItems} testId="chat-menu" /> : null}
      </div>
      {summary ? (
        <p
          className="truncate pb-2 text-xs text-muted-foreground"
          title={summary}
          data-testid="chat-summary"
        >
          {summary}
        </p>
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
  // A blocked send waits for an answer to the open question: not an error, and when the
  // question is on screen its card already says so (one status per region).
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
