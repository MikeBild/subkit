import type { HistoryEntry } from "@ui/lib/input-history";
import { IconButton } from "@ui/molecules/icon-button";
import { CHAT_COLUMN } from "@ui/templates/chat-layout";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useReducer, useRef } from "react";
import { ApiError, type ConversationDetail } from "@/api/client";
import { PromptInputProvider } from "@/components/ai-elements/prompt-input";
import { ContextHelp } from "@/components/cockpit/patterns";
import { SECTION_HEADING } from "@/components/cockpit/patterns/section";
import { useI18n } from "@/lib/i18n-context";
import {
  addAttachments,
  attachmentName,
  attachmentSize,
  type PendingAttachment,
} from "../api/attachments";
import { useComposerTray } from "../hooks/tray";
import type { ChatTurn } from "../hooks/turn";
import type { ChatModelSelection } from "../model/chat-models";
import type { AttachmentPreview, RestoreComposer } from "../model/labels";
import { type QueuedTurn, queueReducer, readyToSend } from "../model/queue";
import type { ChatText } from "../model/text";
import { BudgetPill } from "./budget-pill";
import { ChatModelPicker } from "./chat-model-picker";
import { ChatComposer } from "./composer";
import { ModelCheckLine } from "./model-check-line";
import { ComposerTrayNotice } from "./tray-view";
import { TrialNotice } from "./trial-notice";
import { UsageMeter } from "./usage-meter";

export function ChatComposerArea({
  turn,
  conversationFailed,
  busy,
  status,
  runScope,
  composerHint,
  initialInput,
  pendingText,
  attachments,
  setAttachments,
  setPreview,
  restoreComposer,
  budget,
  starters,
  models,
  onModelChange,
  modelChanging = false,
  usage = null,
  autoSend = false,
  sent,
  keepHistory = true,
}: {
  turn: ChatTurn;
  conversationFailed: boolean;
  busy: boolean;
  status: "streaming" | "ready";
  runScope: string | null;
  composerHint: { text: string; visible: boolean; question?: boolean } | null;
  initialInput: string;
  pendingText: ChatText | null;
  attachments: PendingAttachment[];
  setAttachments: React.Dispatch<React.SetStateAction<PendingAttachment[]>>;
  setPreview: (preview: AttachmentPreview) => void;
  restoreComposer: React.RefObject<RestoreComposer | null>;
  budget: "tightening" | "critical" | null;
  starters?: ReactNode;
  models: ChatModelSelection;
  onModelChange?: ((model: string) => void) | undefined;
  modelChanging?: boolean;
  usage?: ConversationDetail["usage"] | null;
  autoSend?: boolean;
  sent?: readonly HistoryEntry[];
  keepHistory?: boolean;
}) {
  const { t } = useI18n();
  const { sessionKey, stop, submitTurn } = turn;
  const tray = useComposerTray(sessionKey);
  const [queued, dispatch] = useReducer(queueReducer, null);
  const sending = useRef<QueuedTurn | null>(null);
  const sessionRef = useRef(sessionKey);
  useEffect(() => {
    if (sessionRef.current === sessionKey) return;
    sessionRef.current = sessionKey;
    dispatch({ type: "remove" });
  }, [sessionKey]);
  useEffect(() => {
    if (!readyToSend(queued, busy) || sending.current === queued) return;
    sending.current = queued;
    dispatch({ type: "take" });
    void submitTurn(queued.message, queued.references, queued.trayIds).then((sent) => {
      if (!sent) tray.release(queued.trayIds);
    });
  }, [queued, busy, submitTurn, tray]);
  return (
    <div
      className="scrollbar-thin shrink-0 overflow-y-auto px-4 sm:px-8 bg-background/95 pt-3 pb-3 supports-[backdrop-filter]:backdrop-blur [scrollbar-gutter:stable]"
      data-testid="chat-composer-area"
      hidden={conversationFailed}
    >
      <div className={CHAT_COLUMN}>
        <TrialNotice
          accessFailed={
            turn.turnFailure?.code === "ai_access_missing" ||
            (turn.sendError instanceof ApiError && turn.sendError.code === "ai_access_missing")
          }
        />
        <ModelCheckLine />
        {starters}
        {composerHint?.question ? (
          <div className="mb-2 flex min-w-0 items-start gap-1" data-testid="chat-composer-question">
            <p
              id="chat-composer-hint"
              className={`${SECTION_HEADING} min-w-0 [overflow-wrap:anywhere]`}
              data-testid="chat-composer-hint"
            >
              {composerHint.text}
            </p>
            {runScope ? (
              <ContextHelp label={t("chat.text.questionHelp")} testId="chat-task-run-scope">
                {runScope}
              </ContextHelp>
            ) : null}
          </div>
        ) : composerHint ? (
          <p
            id="chat-composer-hint"
            className={composerHint.visible ? "mb-2 text-sm text-muted-foreground" : "sr-only"}
            data-testid="chat-composer-hint"
          >
            {composerHint.text}
          </p>
        ) : null}
        <ComposerTrayNotice
          problems={tray.problems}
          onRemove={(ids) => void tray.remove(ids)}
          onDismiss={tray.dismiss}
        />
        {queued ? (
          <div
            className="mb-2 flex min-w-0 items-center gap-2 rounded-xl border border-dashed px-3 py-1.5 text-sm"
            data-testid="chat-queued"
          >
            <span className="min-w-0 flex-1 truncate" title={queued.message}>
              {queued.message}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {t("chat.queue.pending")}
            </span>
            <IconButton
              label={t("chat.queue.remove")}
              size="icon-xs"
              onClick={() => {
                tray.release(queued.trayIds);
                dispatch({ type: "remove" });
              }}
              data-testid="chat-queued-remove"
            >
              <X />
            </IconButton>
          </div>
        ) : null}
        <PromptInputProvider key={sessionKey} initialInput={initialInput}>
          <ChatComposer
            disabled={false}
            queueing={busy}
            status={status}
            placeholder={
              pendingText
                ? (pendingText.placeholder ?? t("chat.text.placeholder"))
                : t("chat.composer.placeholder")
            }
            answer={pendingText}
            describedBy={composerHint ? "chat-composer-hint" : undefined}
            attachments={attachments}
            onAttach={(next) => setAttachments((current) => addAttachments(current, next))}
            onRemoveAttachment={(key) =>
              setAttachments((current) => current.filter((item) => item.key !== key))
            }
            onOpenAttachment={(attachment) =>
              setPreview({
                name: attachmentName(attachment),
                size: attachmentSize(attachment),
                ...(attachment.kind === "upload"
                  ? { file: attachment.file, contentType: attachment.file.type }
                  : { fileId: attachment.id, contentType: attachment.contentType }),
              })
            }
            onStop={stop}
            tray={tray.chips}
            onOpenTray={(chip) =>
              setPreview({
                name: chip.name,
                size: chip.size,
                fileId: chip.fileId,
                contentType: chip.contentType,
              })
            }
            onRemoveTray={(id) => void tray.remove([id])}
            onSend={async (message, references) => {
              const ids = tray.chips.map((chip) => chip.id);
              tray.hold(ids);
              if (busy) {
                dispatch({ type: "queue", turn: { message, references, trayIds: ids } });
                return true;
              }
              const sent = await submitTurn(message, references, ids);
              if (!sent) tray.release(ids);
              return sent;
            }}
            restoreRef={restoreComposer}
            autoSend={autoSend}
            sent={sent}
            keepHistory={keepHistory}
            tools={
              <>
                <BudgetPill budget={budget} />
                <UsageMeter usage={usage} />
                <ChatModelPicker
                  selection={models}
                  onChange={onModelChange}
                  disabled={busy || modelChanging}
                />
              </>
            }
          />
        </PromptInputProvider>
      </div>
    </div>
  );
}
