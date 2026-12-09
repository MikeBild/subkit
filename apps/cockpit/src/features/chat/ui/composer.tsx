import { useInputHistory } from "@ui/hooks/use-input-history";
import type { HistoryEntry } from "@ui/lib/input-history";
import { IconButton } from "@ui/molecules/icon-button";
import { FileText, Paperclip, SendHorizontal } from "lucide-react";
import { type MutableRefObject, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { ConversationReference } from "@/api/client";
import { chatSeedFromUrl } from "@/app/links";
import { useSession } from "@/app/session";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import { Button, Popover, PopoverAnchor } from "@/components/cockpit/patterns";
import {
  useMentionCandidates,
  useSeedMentionReferences,
} from "@/features/chat/api/mention-sources";
import {
  dedupeReferences,
  mentionTokenText,
  reconcileReferences,
} from "@/features/chat/model/mentions";
import { DictationControl, insertTranscript } from "@/features/voice";
import { useI18n } from "@/lib/i18n-context";
import { useDirtyGuard } from "@/lib/use-dirty-guard";
import {
  attachmentName,
  attachmentSize,
  type PendingAttachment,
  pendingKey,
  takeAttachmentFiles,
} from "../api/attachments";
import { dropSendFlag } from "../hooks/chat-path";
import { useComposerHistory } from "../hooks/composer-history";
import type { RestoreComposer } from "../model/labels";
import { type ChatText, composerAnswerAccepted } from "../model/text";
import type { TrayChip } from "../model/tray-model";
import { MentionPicker, useMentionInput } from "./mention-picker";
import { AttachmentChip } from "./parts";
import { ComposerTrayChips } from "./tray-view";

const NO_SENT: readonly HistoryEntry[] = [];

export function ChatComposer({
  disabled,
  status,
  placeholder,
  describedBy,
  attachments,
  onAttach,
  onRemoveAttachment,
  onOpenAttachment,
  onSend,
  onStop,
  restoreRef,
  answer,
  tray = [],
  onOpenTray = () => {},
  onRemoveTray = () => {},
  autoSend = false,
  tools,
  queueing = false,
  sent = NO_SENT,
  keepHistory = true,
}: {
  disabled: boolean;
  status: React.ComponentProps<typeof PromptInputSubmit>["status"];
  placeholder: string;
  describedBy?: string;
  attachments: readonly PendingAttachment[];
  onAttach: (attachments: PendingAttachment[]) => void;
  onRemoveAttachment: (key: string) => void;
  onOpenAttachment: (attachment: PendingAttachment) => void;
  onSend: (message: string, references: ConversationReference[]) => Promise<boolean>;
  onStop: () => void;
  restoreRef: MutableRefObject<RestoreComposer | null>;
  answer: ChatText | null;
  tray?: readonly TrayChip[];
  onOpenTray?: (chip: TrayChip) => void;
  onRemoveTray?: (id: string) => void;
  autoSend?: boolean;
  tools?: ReactNode;
  queueing?: boolean;
  sent?: readonly HistoryEntry[];
  keepHistory?: boolean;
}) {
  const { t } = useI18n();
  const session = useSession();
  const controller = usePromptInputController();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const [references, setReferences] = useState<ConversationReference[]>([]);
  const seedReferences = useMemo(() => chatSeedFromUrl(window.location.search).references, []);
  const seeded = useSeedMentionReferences(seedReferences);
  const seededKey = useMemo(
    () => seeded.references.map((reference) => `${reference.type}:${reference.id}`).join(","),
    [seeded.references],
  );
  const [seedSettled, setSeedSettled] = useState(seedReferences.length === 0);
  const seedPending = !seedSettled && !seeded.failed;
  const appliedSeed = useRef<string | null>(null);
  const setInput = controller.textInput.setInput;
  const [answerRejected, setAnswerRejected] = useState(false);
  const history = useComposerHistory(sent);
  const answerId = answer?.id ?? null;
  const answerDefault = answer?.initialValue ?? null;
  const currentInput = useRef(controller.textInput.value);
  currentInput.current = controller.textInput.value;
  useEffect(() => {
    setAnswerRejected(false);
    if (answerId && answerDefault && !currentInput.current.trim()) setInput(answerDefault);
  }, [answerId, answerDefault, setInput]);
  useEffect(() => {
    if (!seededKey || appliedSeed.current === seededKey) return;
    appliedSeed.current = seededKey;
    setReferences((current) => dedupeReferences([...seeded.references, ...current]));
    const tokens = seeded.references.map(mentionTokenText).join(" ");
    const text = controller.textInput.value;
    setInput(text ? `${tokens} ${text}` : tokens);
    setSeedSettled(true);
  }, [controller.textInput.value, seeded.references, seededKey, setInput]);
  useEffect(() => {
    restoreRef.current = (text, restored) => {
      setInput(text);
      setReferences(restored);
    };
    return () => {
      restoreRef.current = null;
    };
  }, [restoreRef, setInput]);
  const submit = async (text: string) => {
    if (seedPending) return;
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0 && tray.length === 0) return;
    if (!composerAnswerAccepted(answer, trimmed)) {
      setAnswerRejected(true);
      throw new Error("answer rejected");
    }
    setAnswerRejected(false);
    const picked = reconcileReferences(trimmed, references);
    const remembered = answer === null && keepHistory;
    if (remembered) history.remember(trimmed);
    controller.textInput.clear();
    setReferences([]);
    if (!(await onSend(trimmed, picked))) throw new Error("request handed back");
    if (remembered) history.keep(trimmed);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const autoSent = useRef(false);
  const autoText = controller.textInput.value;
  useEffect(() => {
    if (!autoSend || autoSent.current || seedPending || disabled || queueing || !autoText.trim())
      return;
    autoSent.current = true;
    dropSendFlag();
    submitRef.current(autoText).catch(() => undefined);
  }, [autoSend, seedPending, disabled, queueing, autoText]);
  const [query, setQuery] = useState<string | null>(null);
  const { candidates, isLoading } = useMentionCandidates(query, session.permissions);
  const mentions = useMentionInput({
    value: controller.textInput.value,
    setValue: controller.textInput.setInput,
    textareaRef,
    references,
    setReferences,
    candidates,
    loading: isLoading,
    onQueryChange: setQuery,
    onPickFile: (candidate) =>
      onAttach([
        {
          key: pendingKey(),
          kind: "file",
          id: candidate.id,
          name: candidate.title,
          size: candidate.size,
          contentType: candidate.contentType,
        },
      ]),
  });
  const recall = useInputHistory({
    entries: history.entries,
    setValue: setInput,
    blocked: mentions.open,
  });
  const recalled = useRef(false);
  const take = (files: readonly File[]) => {
    const taken = takeAttachmentFiles(files, t);
    if (taken.length > 0) onAttach(taken);
  };
  const streaming = status === "streaming";
  const insertDictation = (transcript: string) => {
    const textarea = textareaRef.current;
    const selection = textarea
      ? { start: textarea.selectionStart, end: textarea.selectionEnd }
      : null;
    const next = insertTranscript(controller.textInput.value, selection, transcript);
    setInput(next.value);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(next.caret, next.caret);
    });
  };
  useDirtyGuard(controller.textInput.value.trim().length > 0 || attachments.length > 0);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || textarea.disabled) return;
    const active = textarea.ownerDocument.activeElement;
    if (active && active !== textarea.ownerDocument.body) return;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (!coarse) textarea.focus({ preventScroll: true });
  }, []);
  return (
    <Popover open={mentions.open} onOpenChange={(open) => !open && mentions.close()}>
      <PopoverAnchor asChild>
        <div className="relative" ref={composerRef}>
          <MentionPicker
            open={mentions.open}
            groups={mentions.groups}
            highlighted={mentions.highlighted}
            loading={isLoading}
            onHighlight={mentions.setHighlighted}
            onSelect={mentions.select}
          />
          <PromptInput
            data-testid="chat-composer"
            inputGroupClassName="h-auto gap-1.5 rounded-xl p-2 has-[[data-slot=input-group-control]:focus-visible]:ring-2 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/30"
            onSubmit={({ text }) => submit(text)}
          >
            {attachments.length > 0 || tray.length > 0 ? (
              <PromptInputHeader className="p-0" data-testid="chat-attachments">
                {attachments.map((attachment, index) => (
                  <AttachmentChip
                    key={attachment.key}
                    name={attachmentName(attachment)}
                    size={attachmentSize(attachment)}
                    icon={FileText}
                    onOpen={() => onOpenAttachment(attachment)}
                    onRemove={() => onRemoveAttachment(attachment.key)}
                    testId={`chat-attachment-${index}`}
                  />
                ))}
                <ComposerTrayChips chips={tray} onOpen={onOpenTray} onRemove={onRemoveTray} />
              </PromptInputHeader>
            ) : null}
            <PromptInputBody>
              <PromptInputTextarea
                ref={textareaRef}
                name="message"
                className="min-h-10 px-2 py-1 leading-6"
                placeholder={placeholder}
                aria-label={t("chat.composer.label")}
                aria-describedby={describedBy}
                aria-invalid={answerRejected || undefined}
                disabled={disabled}
                aria-keyshortcuts={history.entries.length > 0 ? "ArrowUp" : undefined}
                onKeyDown={(event) => {
                  recalled.current = false;
                  if (mentions.onKeyDown(event)) return;
                  recalled.current = recall.onKeyDown(event);
                }}
                onChange={(event) => {
                  setAnswerRejected(false);
                  mentions.onChange(event.currentTarget.value, event.currentTarget.selectionStart);
                }}
                onClick={(event) => mentions.onCaretMove(event.currentTarget.selectionStart)}
                onKeyUp={(event) => {
                  if (recalled.current) return;
                  if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End")
                    mentions.onCaretMove(event.currentTarget.selectionStart);
                }}
                onPaste={(event) => {
                  const files = [...(event.clipboardData?.files ?? [])];
                  if (files.length === 0) return;
                  event.preventDefault();
                  take(files);
                }}
                onBlur={mentions.close}
                data-testid="chat-composer-input"
              />
            </PromptInputBody>
            <PromptInputFooter className="p-0" data-testid="chat-composer-tools">
              <span className="inline-flex items-center gap-1">
                <IconButton
                  label={t("chat.attach")}
                  disabled={disabled}
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="chat-attach"
                >
                  <Paperclip />
                </IconButton>
                <DictationControl
                  disabled={disabled}
                  scopeRef={composerRef}
                  onTranscript={insertDictation}
                />
              </span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  take([...(event.currentTarget.files ?? [])]);
                  event.currentTarget.value = "";
                }}
                data-testid="chat-attach-input"
              />
              <span className="flex min-w-0 items-center justify-end gap-2">
                {tools}
                <PromptInputSubmit
                  variant="outline"
                  status={status}
                  onStop={onStop}
                  disabled={streaming ? false : disabled || seedPending}
                  aria-label={t(streaming ? "chat.stop" : "chat.submit")}
                  tooltip={t(streaming ? "chat.stop" : "chat.submit")}
                  data-testid="chat-composer-submit"
                >
                  {streaming ? undefined : <SendHorizontal className="size-4" />}
                </PromptInputSubmit>
              </span>
            </PromptInputFooter>
          </PromptInput>
          {answerRejected ? (
            <p
              role="alert"
              className="mt-1 text-sm text-destructive"
              data-testid="chat-composer-invalid"
            >
              {t("chat.text.invalid")}
            </p>
          ) : null}
          {seeded.failed ? (
            <div
              className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"
              data-testid="chat-reference-seed-pending"
            >
              <span>{t("chat.references.unavailable")}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={seeded.retry}
                data-testid="chat-reference-seed-retry"
              >
                {t("chat.activation.retry")}
              </Button>
            </div>
          ) : null}
        </div>
      </PopoverAnchor>
    </Popover>
  );
}
