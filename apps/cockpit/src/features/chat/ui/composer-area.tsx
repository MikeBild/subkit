import type { HistoryEntry } from "@ui/lib/input-history";
import { IconButton } from "@ui/molecules/icon-button";
import { CHAT_COLUMN } from "@ui/templates/chat-layout";
import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo } from "react";
import { ApiError, type ConversationDetail, type ConversationReference } from "@/api/client";
import { PromptInputProvider } from "@/components/ai-elements/prompt-input";
import { ContextHelp } from "@/components/cockpit/patterns";
import { SECTION_HEADING } from "@/components/cockpit/patterns/section";
import { useI18n } from "@/lib/i18n-context";
import { addAttachments, attachmentName, attachmentSize } from "../api/attachments";
import { type ChatDraftStore, useCurrentDraft } from "../hooks/drafts";
import { useComposerTray } from "../hooks/tray";
import type { ChatTurn } from "../hooks/turn";
import type { ChatModelSelection } from "../model/chat-models";
import type { AttachmentPreview } from "../model/labels";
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
  drafts,
  pendingText,
  setPreview,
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
  drafts: ChatDraftStore;
  pendingText: ChatText | null;
  setPreview: (preview: AttachmentPreview) => void;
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
  const { edit, takeQueued } = drafts;
  const { view, draft, trayHeldBack } = useCurrentDraft(drafts);
  const { text, references, attachments, queued, seeded } = draft;
  const chips = tray.chips.filter((chip) => !trayHeldBack.has(chip.id));
  const setText = useCallback((next: string) => edit(view, () => ({ text: next })), [edit, view]);
  const setReferences = useCallback(
    (next: ConversationReference[]) => edit(view, () => ({ references: next })),
    [edit, view],
  );
  const markSeeded = useCallback(() => edit(view, () => ({ seeded: true })), [edit, view]);
  const input = useMemo(() => ({ value: text, onChange: setText }), [text, setText]);
  const sendNow = async (
    message: string,
    picked: ConversationReference[],
    trayIds: readonly string[],
  ) => {
    tray.hold(trayIds);
    const sent = await submitTurn(message, picked, trayIds);
    if (!sent) tray.release(trayIds);
    return sent;
  };
  useEffect(() => {
    if (!queued || busy) return;
    const next = takeQueued(view);
    if (next) void sendNow(next.message, next.references, next.trayIds);
  });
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
              onClick={() => takeQueued(view)}
              data-testid="chat-queued-remove"
            >
              <X />
            </IconButton>
          </div>
        ) : null}
        <PromptInputProvider key={sessionKey} input={input}>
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
            references={references}
            onReferences={setReferences}
            seeded={seeded}
            onSeeded={markSeeded}
            onAttach={(next) =>
              edit(view, (current) => ({ attachments: addAttachments(current.attachments, next) }))
            }
            onRemoveAttachment={(key) =>
              edit(view, (current) => ({
                attachments: current.attachments.filter((item) => item.key !== key),
              }))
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
            tray={chips}
            onOpenTray={(chip) =>
              setPreview({
                name: chip.name,
                size: chip.size,
                fileId: chip.fileId,
                contentType: chip.contentType,
              })
            }
            onRemoveTray={(id) => void tray.remove([id])}
            onSend={async (message, picked) => {
              const trayIds = chips.map((chip) => chip.id);
              if (!busy) return sendNow(message, picked, trayIds);
              drafts.queue(view, { message, references: picked, trayIds });
              return true;
            }}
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
