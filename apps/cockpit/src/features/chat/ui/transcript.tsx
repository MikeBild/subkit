import { FadeIn, Skeleton } from "@ui/atoms/skeleton";
import type { ChatTimeMark } from "@ui/lib/chat-time";
import { useUi } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ChatBubble } from "@ui/molecules/chat-bubble";
import { ChatDaySeparator, ChatTime } from "@ui/molecules/chat-time";
import { CHAT_COLUMN } from "@ui/templates/chat-layout";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { ConversationDetail } from "@/api/client";
import { useDisplayTimeZone } from "@/app/display-time-zone";
import { chatMessageAnchor } from "@/app/links";
import { useSession } from "@/app/session";
import { MessageResponse } from "@/components/ai-elements/message";
import {
  Button,
  DataState,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/cockpit/patterns";
import { useConversationTasks } from "@/features/tasks";
import { DiffCard } from "@/features/workflows";
import { useI18n } from "@/lib/i18n-context";
import type { ChatLookups } from "../hooks/lookups";
import type { ChatQuestions } from "../hooks/questions";
import { useSignInFinished } from "../hooks/sign-in-finished";
import { useTelegramOffer } from "../hooks/telegram-offer";
import type { ChatTurn } from "../hooks/turn";
import { oauthSignInCompletes } from "../model/approval";
import {
  answerPhase,
  type BubbleSide,
  bubbleContinues,
  bubbleSide,
  previousSides,
} from "../model/bubble-model";
import type { DecisionFailure } from "../model/decision-failure";
import { askAgainCallId } from "../model/expired-request";
import { NO_LIVE_REVIEWS, textFromPart } from "../model/labels";
import { reauthToResume } from "../model/reauth";
import { repeatedAbstentions, runApprovalAnchors } from "../model/run-approval";
import { optimisticUiMessage } from "../model/session";
import { skillFromAnswerPrompt } from "../model/skill-from-answer";
import { messageIdFromHash, tasksBySourceMessage } from "../model/source-tasks";
import {
  declinedRetryKey,
  declinedSave,
  declinedTail,
  foldTranscript,
  hiddenHandoffFillers,
  toolRole,
  unsavedTask,
} from "../model/steps";
import { isRunContinuation } from "../model/task-run";
import { transcriptTimeMarks } from "../model/timestamps";
import { groupMessageParts } from "../model/transcript";
import { ChatActivityLine } from "./activity-line";
import { useChatAuthor } from "./author";
import { ChatMessage } from "./message";
import { CHAT_MARKDOWN_COMPONENTS } from "./message-link";
import { MessageTasks } from "./message-tasks";
import { FollowSubmittedTurn } from "./parts";
import { CHAT_INDENT, CHAT_TURN_GAP } from "./rhythm";
import { SecretOnceCard } from "./secret-once-card";
import { TelegramOffer } from "./telegram-offer";

export function ChatTranscript({
  turn,
  questions,
  lookups,
  activeId,
  messages,
  conversationFailed,
  conversationMissing,
  conversationLoading,
  onRetryLoad,
  startEmpty,
  showOptimistic,
  busy,
  decisionErrorFor,
  openStoredFile,
  playbookPlacement,
  playbookSummary,
  dock,
}: {
  turn: ChatTurn;
  questions: ChatQuestions;
  lookups: ChatLookups;
  activeId: string | null;
  messages: ConversationDetail["messages"];
  conversationFailed: boolean;
  conversationMissing: boolean;
  conversationLoading: boolean;
  onRetryLoad: () => void;
  startEmpty: boolean;
  showOptimistic: boolean;
  busy: boolean;
  decisionErrorFor: (id: string | undefined) => DecisionFailure | false;
  openStoredFile: (fileId: string) => void;
  playbookPlacement: { inlineIndex: number | null; atEnd: boolean };
  playbookSummary: React.ReactNode;
  dock: React.ReactNode;
}) {
  const { t } = useI18n();
  const { now } = useUi();
  const timeZone = useDisplayTimeZone();
  const { permissions } = useSession();
  const sourceTasks = useConversationTasks(activeId, permissions.includes("task:read"));
  const tasksByMessage = useMemo(
    () => tasksBySourceMessage(sourceTasks.data?.items ?? []),
    [sourceTasks.data],
  );
  const telegramOffer = useTelegramOffer(sourceTasks.data?.items ?? []);
  const hasMessages = messages.length > 0;
  useEffect(() => {
    const target = hasMessages ? messageIdFromHash(window.location.hash) : null;
    if (target)
      document.getElementById(chatMessageAnchor(target))?.scrollIntoView({ block: "center" });
  }, [hasMessages]);
  const {
    sessionKey,
    send,
    decide,
    sendPending,
    optimistic,
    liveCalls,
    streamedDiffs,
    secrets,
    streamedText,
    submitTurn,
    submitForm,
    submitChoice,
    submitApproval,
    beginOperation,
  } = turn;
  const { pendingDecision, pendingChoice, pendingForm, pendingText } = questions;
  const {
    answerMessageIds,
    nameFor,
    workflowNameFor,
    attachmentFor,
    liveReviewCalls,
    latestPreviewCallId,
    savedPreviews,
  } = lookups;
  const pendingToolCallIds = new Set(
    [pendingDecision, pendingChoice, pendingForm, pendingText]
      .map((question) => question?.toolCallId)
      .filter((id): id is string => Boolean(id)),
  );
  const pendingApprovalId =
    pendingDecision?.toolCallId ??
    pendingChoice?.toolCallId ??
    pendingForm?.toolCallId ??
    pendingText?.toolCallId ??
    null;
  const grouped = messages.map((message) => ({
    id: message.id,
    role: message.role,
    groups: groupMessageParts(message.parts, pendingApprovalId),
  }));
  const transcriptTools = grouped.flatMap((message) =>
    message.groups.flatMap((group) =>
      group.kind === "tool" ? [group.tool] : group.kind === "background" ? group.tools : [],
    ),
  );
  const runApprovals = runApprovalAnchors(transcriptTools);
  const abstentionRepeats = repeatedAbstentions(messages);
  const askAgainId = pendingToolCallIds.size > 0 ? null : askAgainCallId(transcriptTools);
  useSignInFinished((finished) => {
    if (pendingDecision && oauthSignInCompletes(pendingDecision, finished)) {
      submitApproval(pendingDecision.id, true);
      return;
    }
    if (pendingToolCallIds.size > 0 || busy) return;
    const reauth = reauthToResume(transcriptTools, window.location.origin, finished);
    if (reauth)
      void submitTurn(t("chat.reauth.signedIn"), [
        {
          type: "connector",
          id: reauth.connectorId,
          label: reauth.label || t("chat.reauth.title"),
        },
      ]);
  });
  const runApprovalCalls = new Set(runApprovals.keys());
  const folded = foldTranscript(grouped, (tool) =>
    toolRole(tool, {
      pendingToolCallIds,
      liveReviews: liveReviewCalls,
      origin: window.location.origin,
      runApprovals: runApprovalCalls,
      askAgainCallId: askAgainId,
    }),
  );
  const lastUser = messages.reduce(
    (found, message, index) => (message.role === "user" ? index : found),
    -1,
  );
  const layout = folded.map((items, index) =>
    busy && index > lastUser ? items.filter((item) => item.kind !== "steps") : items,
  );
  const hiddenFillers = hiddenHandoffFillers(
    messages.map((message) => ({
      id: message.id,
      role: message.role,
      text: message.parts.map(textFromPart).filter(Boolean).join("\n").trim() || null,
    })),
  );
  const shows = messages.map(
    (message, index) =>
      isRunContinuation(message) ||
      (layout[index] ?? []).some(
        (item) =>
          item.kind !== "group" ||
          item.group.kind !== "part" ||
          Boolean(textFromPart(item.group.part)?.trim()),
      ) ||
      (tasksByMessage.get(message.id) ?? []).length > 0,
  );
  const settled = !(busy || pendingToolCallIds.size > 0 || sendPending || showOptimistic);
  const declined = settled ? declinedTail(grouped) : null;
  const unsaved = settled ? unsavedTask(grouped) : null;
  const spoken = messages.map((message) => ({
    role: message.role,
    spoke:
      !hiddenFillers.has(message.id) &&
      message.parts.some((part) => Boolean(textFromPart(part)?.trim())),
  }));
  const above = previousSides(spoken);
  const lastAnswer = spoken.reduce(
    (found, entry, index) => (entry.role === "assistant" && entry.spoke ? index : found),
    -1,
  );
  const answer = answerPhase({
    streamedText,
    openCalls: liveCalls.filter((call) => !call.done).length,
  });
  const live = answer !== "none";
  const [liveAt, setLiveAt] = useState<string | null>(null);
  useEffect(() => {
    setLiveAt(live ? new Date(now()).toISOString() : null);
  }, [live, now]);
  const timeMarks = transcriptTimeMarks(
    [
      ...messages.map((message, index) => ({
        at: message.created_at,
        role: message.role,
        shown: Boolean(shows[index]),
      })),
      { at: optimistic?.sentAt, role: "user", shown: Boolean(showOptimistic && optimistic) },
      { at: liveAt, role: "assistant", shown: live },
    ],
    timeZone,
  );
  const lastRole = messages.at(-1)?.role;
  const streamContinues =
    !showOptimistic &&
    lastRole !== undefined &&
    bubbleSide(lastRole) === "subkit" &&
    spoken.at(-1)?.spoke === true;
  return (
    <MessageScrollerProvider key={sessionKey} autoScroll>
      <FollowSubmittedTurn submittedAt={Math.max(send.submittedAt, decide.submittedAt)} />
      <MessageScroller className="h-0 min-h-0 flex-1" data-testid="chat-transcript">
        <MessageScrollerViewport
          className="px-4 py-6 sm:px-8"
          style={{ scrollbarGutter: "stable" }}
        >
          <MessageScrollerContent className={cn(CHAT_COLUMN, CHAT_TURN_GAP)}>
            {conversationFailed ? (
              <DataState
                state="error"
                line={t(conversationMissing ? "chat.notFound" : "chat.loadFailed")}
                onRetry={conversationMissing ? undefined : onRetryLoad}
                testId="chat-load-failed"
              />
            ) : conversationLoading && !sendPending && !showOptimistic ? (
              <DataState
                state="loading"
                line={t("platform.inProgress")}
                skeleton={<ChatTranscriptSkeleton />}
                className={cn("flex flex-col", CHAT_TURN_GAP)}
                testId="chat-loading"
              />
            ) : messages.length === 0 && !sendPending && !showOptimistic ? (
              <div className="flex flex-1 py-6" data-testid="chat-empty">
                <p className="text-sm text-muted-foreground">
                  {t(startEmpty ? "chat.empty.title" : "chat.start.label")}
                </p>
              </div>
            ) : (
              messages.map((message, index) => (
                <Fragment key={message.id}>
                  {!shows[index] ? null : (
                    <MessageScrollerItem
                      id={chatMessageAnchor(message.id)}
                      className="group/turn relative"
                    >
                      <TimeHead
                        mark={timeMarks[index]}
                        at={message.created_at}
                        side={bubbleSide(message.role)}
                        timeZone={timeZone}
                        testId={`chat-message-${index}`}
                      />
                      <ChatMessage
                        conversationId={activeId ?? undefined}
                        message={message}
                        messageIndex={index}
                        items={layout[index]}
                        continued={bubbleContinues(above[index] ?? null, bubbleSide(message.role))}
                        pendingApprovalId={pendingApprovalId}
                        approval={pendingDecision}
                        choice={pendingChoice}
                        form={pendingForm}
                        text={pendingText}
                        onForm={submitForm}
                        onChoice={submitChoice}
                        answersQuestion={answerMessageIds.has(message.id)}
                        approvalBusy={busy}
                        busyCardId={turn.decidingId}
                        approvalError={decisionErrorFor(
                          pendingDecision?.id ??
                            pendingChoice?.id ??
                            pendingForm?.id ??
                            pendingText?.id,
                        )}
                        onApproval={submitApproval}
                        nameFor={nameFor}
                        workflowNameFor={workflowNameFor}
                        attachmentFor={attachmentFor}
                        onOpenFile={openStoredFile}
                        liveReviews={liveReviewCalls}
                        runApprovalFor={(callId) => runApprovals.get(callId) ?? null}
                        repeatedAbstention={(callId) => abstentionRepeats.get(callId) ?? null}
                        onAutomationAdjust={(workflowId) =>
                          void submitTurn(t("authority.adjustPrompt"), [
                            {
                              type: "workflow",
                              id: workflowId,
                              label: t("chat.singleRun.thisWorkflow"),
                            },
                          ])
                        }
                        latestPreviewCallId={latestPreviewCallId}
                        savedPreviews={savedPreviews}
                        onInstruction={(instruction) =>
                          void submitTurn(instruction.message, instruction.references)
                        }
                        askAgainCallId={askAgainId}
                        onAskAgain={(request) =>
                          void submitTurn(
                            request.question
                              ? t("chat.askAgain.prompt", { question: request.question })
                              : t("chat.askAgain.promptGeneric"),
                          )
                        }
                        onReauth={(action) =>
                          void submitTurn(t("chat.reauth.prompt"), [
                            {
                              type: "connector",
                              id: action.connectorId,
                              label: action.label || t("chat.reauth.title"),
                            },
                          ])
                        }
                        onDecision={(toolCallId, approved) =>
                          decide.mutate({
                            toolCallId,
                            approved,
                            conversationId: activeId ?? "",
                            operation: beginOperation(),
                          })
                        }
                      />
                      <MessageTasks
                        {...(!busy &&
                        !pendingDecision &&
                        !pendingForm &&
                        !pendingChoice &&
                        !pendingText &&
                        permissions.includes("skill:write") &&
                        message.role === "assistant" &&
                        spoken[index]?.spoke
                          ? {
                              onCreateSkill: () => {
                                const selected = message.parts
                                  .map(textFromPart)
                                  .filter(Boolean)
                                  .join("\n\n");
                                void submitTurn(
                                  skillFromAnswerPrompt(t, {
                                    text: selected,
                                    latest: index === lastAnswer,
                                  }),
                                  [],
                                );
                              },
                            }
                          : {})}
                        tasks={tasksByMessage.get(message.id) ?? []}
                        testId={`chat-message-${index}-tasks`}
                      />
                      {telegramOffer.messageId === message.id ? (
                        <TelegramOffer onClose={telegramOffer.close} />
                      ) : null}
                    </MessageScrollerItem>
                  )}
                  {index === playbookPlacement.inlineIndex ? playbookSummary : null}
                </Fragment>
              ))
            )}
            {showOptimistic && optimistic ? (
              <MessageScrollerItem key="optimistic" data-testid="chat-pending-message">
                <TimeHead
                  mark={timeMarks[messages.length]}
                  at={optimistic.sentAt}
                  side="answer"
                  timeZone={timeZone}
                  testId="chat-pending-message"
                />
                <ChatMessage
                  conversationId={activeId ?? undefined}
                  message={optimisticUiMessage(optimistic)}
                  messageIndex={messages.length}
                  pendingApprovalId={null}
                  approval={null}
                  choice={null}
                  form={null}
                  onForm={() => {}}
                  onChoice={() => {}}
                  approvalBusy
                  approvalError={false}
                  onApproval={() => {}}
                  onDecision={() => {}}
                  onReauth={() => {}}
                  onAutomationAdjust={() => {}}
                  onInstruction={() => {}}
                  liveReviews={NO_LIVE_REVIEWS}
                  nameFor={nameFor}
                  workflowNameFor={workflowNameFor}
                />
              </MessageScrollerItem>
            ) : null}
            {declined ? (
              <MessageScrollerItem className={CHAT_INDENT} data-testid="chat-declined">
                <p className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  <span>
                    {t(declinedSave(declined) ? "chat.declined.save" : "chat.declined.step")}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void submitTurn(t(declinedRetryKey(declined)))}
                    data-testid="chat-declined-retry"
                  >
                    {t("chat.declined.retry")}
                  </Button>
                </p>
              </MessageScrollerItem>
            ) : null}
            {unsaved ? (
              <MessageScrollerItem className={CHAT_INDENT} data-testid="chat-task-not-saved">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-warning-ink">{t(unsaved.title)}</span>
                  {" · "}
                  {t(unsaved.nextStep)}
                </p>
              </MessageScrollerItem>
            ) : null}
            {busy ? (
              <MessageScrollerItem className={CHAT_INDENT} data-testid="chat-live-status">
                <ChatActivityLine
                  activity={turn.activity}
                  workflowNameFor={workflowNameFor}
                  answerStreaming={answer === "streaming"}
                />
              </MessageScrollerItem>
            ) : null}
            {secrets.map((secret) => (
              <MessageScrollerItem key={secret.id} className={CHAT_INDENT}>
                <SecretOnceCard secret={secret} />
              </MessageScrollerItem>
            ))}
            {streamedDiffs.length > 0 && (
              <MessageScrollerItem className={CHAT_INDENT}>
                <div className="grid gap-3" data-testid="chat-streamed-diffs">
                  {streamedDiffs.map((diff, index) => (
                    <DiffCard
                      key={`${diff.title}-${index}`}
                      testId={`chat-streamed-diff-${index}`}
                      targetLabel={diff.title}
                      before={null}
                      after={null}
                      lines={diff.lines}
                    />
                  ))}
                </div>
              </MessageScrollerItem>
            )}
            {live && (
              <MessageScrollerItem data-testid="chat-answer">
                <TimeHead
                  mark={timeMarks[messages.length + 1]}
                  at={liveAt}
                  side="subkit"
                  timeZone={timeZone}
                  testId="chat-answer"
                />
                <ChatBubble continued={streamContinues}>
                  <AnswerBody text={streamedText} />
                  {answer === "streaming" ? (
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-block h-4 w-1.5 animate-caret bg-foreground align-middle"
                    />
                  ) : null}
                </ChatBubble>
              </MessageScrollerItem>
            )}
            {playbookPlacement.atEnd ? playbookSummary : null}
            {dock}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton
          direction="end"
          label={t("chat.scrollBottom")}
          className="inset-s-auto! end-6! translate-x-0! rtl:translate-x-0!"
          data-testid="chat-scroll-bottom"
        />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

function TimeHead({
  mark,
  at,
  side,
  timeZone,
  testId,
}: {
  mark: ChatTimeMark | undefined;
  at: string | null | undefined;
  side: BubbleSide;
  timeZone: string;
  testId: string;
}) {
  if (!at || !mark || (!mark.day && !mark.time)) return null;
  return (
    <>
      {mark.day ? (
        <ChatDaySeparator at={at} timeZone={timeZone} className="mb-4" testId={`${testId}-day`} />
      ) : null}
      {mark.time ? (
        <ChatTime
          at={at}
          timeZone={timeZone}
          align={side === "answer" ? "end" : "start"}
          testId={`${testId}-time`}
        />
      ) : null}
    </>
  );
}

function AnswerBody({ text }: { text: string }) {
  return (
    <FadeIn>
      <MessageResponse components={CHAT_MARKDOWN_COMPONENTS}>{text}</MessageResponse>
    </FadeIn>
  );
}

const SKELETON_TURNS = [
  { answer: true, lines: ["w-40"] },
  { answer: false, lines: ["w-96", "w-80", "w-56"] },
  { answer: true, lines: ["w-56", "w-32"] },
  { answer: false, lines: ["w-96", "w-72"] },
] as const;

export function ChatTranscriptSkeleton() {
  const author = useChatAuthor();
  return (
    <div aria-hidden data-slot="chat-transcript-skeleton" className="contents">
      {SKELETON_TURNS.map((turn, index) => (
        <ChatBubble
          key={index}
          answer={turn.answer}
          author={author}
          className="flex flex-col overflow-hidden"
        >
          {turn.lines.map((width) => (
            <Skeleton
              key={width}
              className={cn("my-0.5 h-4 shrink", width, turn.answer && "bg-accent-foreground/20")}
            />
          ))}
        </ChatBubble>
      ))}
    </div>
  );
}
