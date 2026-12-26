import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "@ui/lib/utils";
import { ReportProblemButton } from "@ui/molecules/report-problem-button";
import { DetailsPanel } from "@ui/organisms/details-panel";
import { ChatLayout } from "@ui/templates/chat-layout";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiCall } from "@/api/call";
import { type ConversationDetail, setConversationHidden } from "@/api/client";
import { connectivity } from "@/app/connectivity";
import { chatSeedFromUrl } from "@/app/links";
import { useSession } from "@/app/session";
import { useHeldSchedules } from "@/app/use-decisions";
import { MessageScrollerItem, Page } from "@/components/cockpit/patterns";
import { queryView } from "@/components/failure-state";
import {
  type AttachmentPreview,
  AttachmentPreviewSheet,
  activeConversationId,
  addAttachments,
  budgetPill,
  CHAT_DETAILS_ID,
  CHAT_INDENT,
  CHAT_LIST_ID,
  ChatCardStack,
  ChatComposerArea,
  ChatContextContent,
  ChatLivePanel,
  ChatPlaybookLine,
  ChatStart,
  ChatTranscript,
  ConversationDialogs,
  ConversationHead,
  ConversationList,
  type ConversationSelection,
  cardStackOf,
  chatHeaderTitle,
  chatReachable,
  composerHintFor,
  conversationChrome,
  conversationFailureKind,
  conversationVisibility,
  type DecisionFailure,
  decisionFailure,
  draftFor,
  draftSeedFor,
  dropDraftSeed,
  HandoverPageContext,
  historyPaused,
  openSupport,
  openSupportForm,
  optimisticVisible,
  originLine,
  type PendingAttachment,
  type PlaybookAction,
  playbookActionTarget,
  playbookAnchorIndex,
  QuestionDock,
  ReadingColumn,
  type RestoreComposer,
  resumeNextAction,
  resumeSummaryLine,
  runMarker,
  runPlaybook,
  SupportCard,
  selectionFromPath,
  sentEntries,
  setChatPath,
  stackMessagesOf,
  startersVisible,
  supportStore,
  TaskRunLine,
  TurnErrors,
  takeAttachmentFiles,
  type useCardState,
  useChatLookups,
  useChatPanels,
  useChatQuestions,
  useChatTurn,
  useConversation,
  useConversationDialogs,
  useConversationList,
  useConversationModel,
  useLiveReveal,
  useLiveView,
  usePinnedConversations,
  useRunOfConversation,
  useSavedWorkflowBadgeKey,
  useSendSupport,
  useSupportDraft,
  waitsForPerson,
} from "@/features/chat";
import { supportScreenshotAvailable } from "@/features/feedback";
import { budgetPressure, budgetSummary } from "@/features/usage/model";
import { LinkedPaymentApproval } from "@/features/vault";
import { formatDateTime } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { humanFacingText } from "@/lib/presentation";

function reportFromChat(text: string, code: string | null): void {
  openSupport(
    { problem: text, lastError: code },
    chatReachable(connectivity.get(), typeof navigator === "undefined" || navigator.onLine),
  );
}

function ChatSupportArea({
  activeId,
  title,
  cards,
  messages,
  onReply,
}: {
  activeId: string | null;
  title: string | null;
  cards: ReturnType<typeof useCardState>;
  messages: ConversationDetail["messages"];
  onReply: () => void;
}) {
  const { t } = useI18n();
  const draft = useSupportDraft();
  const store = supportStore();
  const extra = useMemo(
    () => (activeId ? [{ label: "conversation_id", value: activeId }] : []),
    [activeId],
  );
  const send = useSendSupport(window.location.pathname, extra);
  const stack = useMemo(
    () =>
      cardStackOf(cards.flow, stackMessagesOf(messages), {
        support: t("support.title"),
        status: t("support.title"),
      }),
    [cards.flow, messages, t],
  );
  const draftId = draft?.id ?? null;
  useEffect(() => {
    if (!draftId) return;
    const frame = requestAnimationFrame(() =>
      document
        .querySelector('[data-testid="support-card"]')
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [draftId]);
  if (!draft && stack.closed.length === 0 && stack.support.length === 0) return null;
  return (
    <MessageScrollerItem className={cn(CHAT_INDENT, "flex flex-col gap-3")}>
      <ChatCardStack
        stack={stack}
        onAct={(id, request) => void cards.act(id, request).catch(() => undefined)}
        onReply={onReply}
      />
      {draft ? (
        <SupportCard
          phase={draft.phase}
          problem={draft.problem}
          editing={draft.editing}
          chips={{
            context: title ? [`@${title}`] : activeId ? [t("support.chip.conversation")] : [],
            lastError: draft.lastError,
            diagnostics: draft.diagnostics,
            screenshot: supportScreenshotAvailable() ? draft.screenshot : null,
          }}
          reply={draft.reply}
          onType={(problem) => store.dispatch({ type: "typed", problem })}
          onToggle={(chip) => store.dispatch({ type: "toggled", chip })}
          onEditing={(editing) => store.dispatch({ type: "editing", editing })}
          onSend={() => void send()}
          onDismiss={() => store.close()}
          onOpenForm={() => {
            openSupportForm(draft);
            store.close();
          }}
        />
      ) : null}
    </MessageScrollerItem>
  );
}

const NO_CALLS: ConversationDetail["tool_calls"] = [];

export function ChatPage() {
  const { t, locale } = useI18n();
  const seed = chatSeedFromUrl(window.location.search);
  const initialPrompt = seed.prompt;
  const [selection, setSelection] = useState<ConversationSelection>(() =>
    selectionFromPath(initialPrompt),
  );
  const [draftSeed] = useState(() => draftSeedFor(selection, seed.draft));
  const [showHidden, setShowHidden] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [preview, setPreview] = useState<AttachmentPreview | null>(null);
  const [dragging, setDragging] = useState(false);
  const [search, setSearch] = useState("");
  const panels = useChatPanels();
  const pins = usePinnedConversations();
  const queryClient = useQueryClient();
  const restoreComposer = useRef<RestoreComposer | null>(null);
  const { list: conversationList, hidden: hiddenConversations } = useConversationList(
    showHidden,
    search,
  );
  const conversations = conversationList.query;
  const activeId = activeConversationId(selection, conversationList.items[0]?.id);
  useEffect(() => {
    if (selection.kind === "automatic" && activeId) setChatPath(activeId, true);
  }, [activeId, selection.kind]);
  useEffect(() => {
    dropDraftSeed();
  }, []);
  const { detail, cards, messages } = useConversation(activeId);
  const turn = useChatTurn({
    selection,
    setSelection,
    firstListedId: conversationList.items[0]?.id,
    activeId,
    detail,
    messages,
    attachments,
    setAttachments,
    restoreComposer,
    cards,
  });
  const { sessionKey, sendPending, decidePending, decide, submitTurn } = turn;
  const fillComposer = (prompt: string) => {
    restoreComposer.current?.(prompt, []);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>(
        '[data-testid="chat-composer-input"]',
      );
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  const dialogs = useConversationDialogs({ activeId, startNew: () => startNew() });
  const current = detail.data?.conversation;
  const run = detail.data ? runMarker(detail.data.draft) : null;
  const questions = useChatQuestions(detail.data);
  const liveId = activeId ?? turn.startedId;
  const liveView = useLiveView({
    conversationId: liveId,
    taskRunId: run?.taskRunId ?? null,
    calls: detail.data?.tool_calls ?? NO_CALLS,
    running: turn.liveCalls,
    busy: turn.sendPending || decidePending,
    waiting: questions.pendingChoice,
    stopTurn: turn.stop,
  });
  const hasDetails = Boolean(current) || liveView.live !== null;
  const detailsOpen = hasDetails && panels.detailsOpen;
  useLiveReveal({
    live: liveView.live,
    conversationId: liveId,
    open: detailsOpen,
    wide: panels.detailsDocked,
    reveal: panels.revealDetails,
  });
  const resume = detail.data?.resume_summary;
  const storedPlaybook = detail.data?.playbook ?? null;
  const { pendingDecision, pendingChoice, pendingForm, pendingText, clock, open } = questions;
  const { choiceOpen, formOpen, anyQuestion, playbookQuestions } = questions;
  const playbookActionTargetFor = (action: PlaybookAction | null) =>
    busy ? null : playbookActionTarget(action, playbookQuestions, clock);
  const openPlaybookQuestion = (id: string) => {
    if (!playbookQuestions.some((question) => question.id === id && open(question))) return;
    const kind =
      pendingDecision?.id === id
        ? "approval"
        : pendingChoice?.id === id
          ? "choice"
          : pendingForm?.id === id
            ? "form"
            : "text";
    panels.setDetailsOpen(false);
    requestAnimationFrame(() => {
      const target =
        kind === "text"
          ? document.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
          : document.querySelector<HTMLElement>(
              `[data-testid="chat-${kind}"], [data-testid^="chat-message-"][data-testid$="-${kind}"]`,
            );
      target?.scrollIntoView({ block: "center" });
      if (target && kind !== "text") target.setAttribute("tabindex", "-1");
      target?.focus();
    });
  };
  const showPlaybookDetails = () => {
    panels.setDetailsOpen(true);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[data-testid="chat-context"] summary')?.focus(),
    );
  };
  const lookups = useChatLookups({
    activeId,
    data: detail.data,
    messages,
    conversations: conversationList.items,
  });
  const { createdResources, referencedResources, attachmentFor, reviewCards, live } = lookups;
  const openStoredFile = (fileId: string) => {
    const linked = attachmentFor(fileId);
    setPreview({
      name: linked?.filename ?? t("chat.attachment.file"),
      size: linked?.size_bytes,
      contentType: linked?.content_type,
      fileId,
    });
  };
  const session = useSession();
  const conversationModel = useConversationModel(current);
  const runState = useRunOfConversation(run?.taskRunId ?? "", session.permissions).data?.state;
  const playbook =
    storedPlaybook && run ? runPlaybook(storedPlaybook, t, runState) : storedPlaybook;
  const heldSchedules = useHeldSchedules(session.permissions);
  const targetWorkflowId =
    !run && resume?.active_target.kind === "workflow" ? resume.active_target.id : null;
  const savedBadgeKey = useSavedWorkflowBadgeKey(
    targetWorkflowId,
    resume?.stage === "workflow_saved",
    session.permissions,
  );
  const heldTarget = heldSchedules.find((schedule) => schedule.workflow_id === targetWorkflowId);
  const nextActionSaid =
    anyQuestion || resume?.stage === "workflow_saved" || !resume
      ? null
      : resumeNextAction(resume.stage, t);
  const nextAction = nextActionSaid === t("chat.context.continue") ? null : nextActionSaid;
  const automationStatus = useQuery({
    queryKey: ["workflow-automation-status", targetWorkflowId],
    enabled: Boolean(targetWorkflowId && session.permissions.includes("schedule:read")),
    queryFn: () =>
      apiCall("get", "/v1/workflows/{id}/automation-status", {
        path: { id: targetWorkflowId ?? "" },
      }),
    ...live,
  });
  const readySchedules =
    automationStatus.data?.schedules?.filter((schedule) => schedule.ready) ?? [];
  const readyAutomations =
    readySchedules.length +
    (automationStatus.data?.inbound_hooks?.filter((hook) => hook.ready).length ?? 0);
  const status = sendPending || decidePending ? "streaming" : "ready";
  const ordered = useMemo(
    () => [...conversationList.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    [conversationList.items],
  );
  const activeRow = ordered.find((conversation) => conversation.id === activeId) ?? null;
  const origin = current
    ? originLine(t, locale, {
        surface: current.surface,
        client: current.origin_client ?? null,
        owner: detail.data?.owner ?? null,
        viewerId: session.principal.id ?? null,
        at: activeRow?.last_activity_at ?? current.updated_at,
      })
    : "";
  const waitsForYou = waitsForPerson({
    questions: [pendingDecision, pendingChoice, pendingForm, pendingText],
    now: clock,
    pendingApproval: resume?.pending_approval ?? null,
    detailLoaded: detail.data !== undefined,
    rowOutcome: activeRow?.outcome,
  });
  const conversationFailed = Boolean(activeId) && queryView(detail, () => false) === "error";
  const conversationLoading = Boolean(activeId) && queryView(detail, () => false) === "loading";
  const runStrip = Boolean(run?.taskRunId && activeId && !conversationFailed);
  const chrome = conversationChrome({ runStrip, contextOpen: detailsOpen });
  const badge = !chrome.headerBadge
    ? null
    : sendPending || decidePending
      ? { label: t("chat.outcome.in_progress"), state: "running" }
      : waitsForYou
        ? { label: t("chat.outcome.awaiting_you"), state: "awaiting_input" }
        : resume?.stage === "workflow_saved"
          ? { label: t(savedBadgeKey), state: "committed" }
          : null;
  const listRows = useMemo(
    () =>
      ordered.map((conversation) => ({
        ...conversation,
        title: conversation.title
          ? humanFacingText(conversation.title, t("tool.referenceHidden"))
          : conversation.title,
      })),
    [ordered, t],
  );
  const startNew = () => {
    setSelection({ kind: "new" });
    turn.navigate("startNew", true);
    setChatPath(null);
    panels.afterSelect();
  };
  const toggleHidden = (conversation: { id: string; hidden?: boolean | undefined }) => {
    void setConversationHidden(conversation.id, !conversation.hidden).then(() =>
      queryClient.invalidateQueries({ queryKey: ["conversations"] }),
    );
  };
  const conversationMissing =
    conversationFailed &&
    conversationFailureKind(detail.error ?? detail.failureReason) === "missing";
  const playbookAnchor = playbook
    ? playbookAnchorIndex(messages, playbook, detail.data?.tool_calls ?? [])
    : null;
  const playbookAnchorMessage = playbookAnchor === null ? null : messages[playbookAnchor];
  const playbookPlacement = {
    inlineIndex:
      playbookAnchor !== null &&
      (playbookAnchorMessage?.role === "assistant" || playbookAnchor < messages.length - 1)
        ? playbookAnchor
        : null,
    atEnd:
      playbookAnchor === null
        ? !messages.some((message) => message.role === "assistant")
        : playbookAnchor === messages.length - 1 && playbookAnchorMessage?.role !== "assistant",
  };
  const playbookSummary =
    playbook && !conversationFailed && chrome.playbookLine ? (
      <MessageScrollerItem key={`playbook-${playbook.id}`} className={CHAT_INDENT}>
        <ChatPlaybookLine
          playbook={playbook}
          actionTarget={playbookActionTargetFor}
          onOpenQuestion={openPlaybookQuestion}
          onShowDetails={showPlaybookDetails}
          refreshFailed={detail.isRefetchError}
        />
      </MessageScrollerItem>
    ) : null;
  const listFailed = queryView(conversations, () => false) === "error";
  const composerHint = composerHintFor(t, { choiceOpen, formOpen, pendingText, sendPending });
  const headerTitle = chatHeaderTitle({
    title: current?.title,
    listTitle: activeRow?.title,
    failed: conversationFailed,
    activeId,
    startedHere: turn.startedHere,
    loaded: Boolean(detail.data),
  });
  const summaryLine =
    conversationFailed || !chrome.headerSummary
      ? null
      : resumeSummaryLine(resume, t, (iso) => formatDateTime(locale, iso));
  const ownerId = detail.data?.owner?.id ?? null;
  const sent = useMemo(
    () => sentEntries(messages, ownerId, session.principal.id),
    [messages, ownerId, session.principal.id],
  );
  const showOptimistic = optimisticVisible(turn.optimistic, sessionKey, messages);
  const canReadStats = session.permissions.includes("stats:read");
  const monthStatus = useQuery({
    queryKey: ["usage-status"],
    enabled: canReadStats,
    queryFn: () => apiCall("get", "/v1/status", {}),
  });
  const budget = budgetPill(budgetPressure(budgetSummary(monthStatus.data)));
  const busy = sendPending || decidePending;
  const showDraftConflict = Boolean(
    resume?.stage === "workflow_draft_conflict" &&
      targetWorkflowId &&
      !anyQuestion &&
      status === "ready",
  );
  const liveTest = resume?.live_test ?? null;
  const showScheduleStep = Boolean(
    heldTarget &&
      !resume?.unsaved &&
      targetWorkflowId &&
      !reviewCards.has(targetWorkflowId) &&
      !anyQuestion &&
      status === "ready",
  );
  const decisionErrorFor = (id: string | undefined): DecisionFailure | false =>
    decide.isError &&
    decide.variables?.operation.session === sessionKey &&
    decide.variables?.elicitationId === id &&
    decisionFailure(decide.error);
  const menuItems =
    current && !conversationFailed
      ? [
          {
            label: t("chat.rename"),
            testId: "chat-rename",
            onSelect: () => {
              dialogs.setRenameTarget(current);
              dialogs.setRenameTitle(current.title || t("chat.untitled"));
            },
          },
          ...(current.owner_id === session.principal.id && !run?.taskRunId
            ? [
                {
                  label: t(
                    conversationVisibility(current) === "team"
                      ? "chat.unshare.menu"
                      : "chat.share.menu",
                  ),
                  testId: "chat-visibility-toggle",
                  onSelect: () => dialogs.askVisibility(current),
                },
              ]
            : []),
          {
            label: t("chat.delete"),
            testId: "chat-delete",
            destructive: true,
            onSelect: () => dialogs.setDeleteTarget(current),
          },
        ]
      : [];
  const headerText =
    headerTitle.kind === "title"
      ? headerTitle.text
      : headerTitle.kind === "loading"
        ? " "
        : t(
            headerTitle.kind === "unavailable"
              ? "chat.unavailable"
              : headerTitle.kind === "untitled"
                ? "chat.untitled"
                : "chat.new",
          );
  const dropFiles = {
    onDragOver: (event: React.DragEvent<HTMLElement>) => {
      if (conversationFailed || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event: React.DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: React.DragEvent<HTMLElement>) => {
      if (conversationFailed || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      const taken = takeAttachmentFiles([...event.dataTransfer.files], t);
      if (taken.length > 0) setAttachments((current) => addAttachments(current, taken));
    },
  };

  return (
    <Page kind="workspace" scroll="content" testId="chat-workspace" header={null}>
      <LinkedPaymentApproval />
      <ChatLayout
        testId="chat-layout"
        listOpen={panels.listOpen}
        detailsOpen={detailsOpen}
        onDismiss={panels.dismiss}
        list={
          <section
            id={CHAT_LIST_ID}
            aria-label={t("chat.conversations")}
            className="flex h-full min-h-0 flex-col bg-background"
            data-testid="chat-list-panel"
          >
            <ConversationList
              conversations={listRows}
              activeId={activeId}
              onNew={startNew}
              search={search}
              onSearch={setSearch}
              pinned={pins.pinned}
              onTogglePin={pins.toggle}
              onToggleHide={toggleHidden}
              showHidden={showHidden}
              hiddenCount={hiddenConversations.data?.items.length ?? 0}
              onToggleHidden={() => setShowHidden((value) => !value)}
              infinite={conversationList.infinite}
              loading={conversations.isPending}
              failed={
                listFailed
                  ? {
                      title: t("chat.list.loadFailed"),
                      onRetry: () => void conversations.refetch(),
                    }
                  : null
              }
              onSelect={(id) => {
                setSelection({ kind: "existing", id });
                turn.navigate("select", false);
                setChatPath(id);
                panels.afterSelect();
              }}
            />
          </section>
        }
        bar={
          <ConversationHead
            headerText={headerText}
            badge={badge}
            listOpen={panels.listOpen}
            onToggleList={() => panels.setListOpen(!panels.listOpen)}
            onNew={startNew}
            playbook={Boolean(playbook)}
            detailsOpen={detailsOpen}
            onToggleDetails={() => panels.setDetailsOpen(!detailsOpen)}
            hasConversation={hasDetails}
            menuItems={menuItems}
            visibility={current && !run?.taskRunId ? conversationVisibility(current) : null}
            summary={summaryLine}
            live={liveView.live}
          />
        }
        details={
          hasDetails ? (
            <DetailsPanel
              id={CHAT_DETAILS_ID}
              testId="chat-context"
              title={t(playbook && !liveView.live ? "chat.playbook.title" : "chat.details.title")}
              onClose={() => panels.setDetailsOpen(false)}
            >
              <ChatLivePanel view={liveView} />
              {current ? (
                <ChatContextContent
                  playbook={playbook}
                  playbookActionTargetFor={playbookActionTargetFor}
                  openPlaybookQuestion={openPlaybookQuestion}
                  refreshFailed={detail.isRefetchError}
                  current={current}
                  origin={origin}
                  anyQuestion={anyQuestion}
                  decidePending={decidePending}
                  resume={resume}
                  nextAction={nextAction}
                  heldTarget={heldTarget}
                  targetWorkflowId={targetWorkflowId}
                  showScheduleStep={showScheduleStep}
                  activeId={activeId}
                  status={status}
                  setContextOpen={panels.setDetailsOpen}
                  submitTurn={submitTurn}
                  referencedResources={referencedResources}
                  createdResources={createdResources}
                />
              ) : null}
            </DetailsPanel>
          ) : undefined
        }
      >
        <div
          className={cn(
            "relative flex h-full min-h-0 min-w-0 flex-1 flex-col",
            dragging && "bg-accent/5 outline-2 -outline-offset-2 outline-dashed outline-accent",
          )}
          data-testid="chat-main"
          data-dragging={dragging ? "true" : undefined}
          {...dropFiles}
        >
          {run?.taskRunId && activeId && runStrip ? (
            <ReadingColumn className="shrink-0 border-b py-2">
              <TaskRunLine
                key={run.taskRunId}
                marker={run}
                conversationId={activeId}
                playbook={storedPlaybook}
                permissions={session.permissions}
                refreshedAt={detail.dataUpdatedAt}
              />
            </ReadingColumn>
          ) : null}
          <TurnErrors
            turn={turn}
            busy={busy}
            questionOpen={Boolean(pendingDecision || pendingChoice || pendingForm)}
          />
          {(turn.sendError || turn.turnFailure) && !turn.failureCause ? (
            <ReadingColumn className="-mt-1 pb-3">
              <ReportProblemButton
                variant="ghost"
                text={turn.turnFailureMessage ?? t("chat.failed")}
                onReport={(text) => reportFromChat(text, turn.failureCode)}
              />
            </ReadingColumn>
          ) : null}
          <HandoverPageContext value={liveView.page}>
            <ChatTranscript
              turn={turn}
              questions={questions}
              lookups={lookups}
              activeId={activeId}
              messages={messages}
              conversationFailed={conversationFailed}
              conversationMissing={conversationMissing}
              conversationLoading={conversationLoading}
              onRetryLoad={() => void detail.refetch()}
              startEmpty={selection.kind === "new" && Boolean(initialPrompt)}
              showOptimistic={showOptimistic}
              busy={busy}
              decisionErrorFor={decisionErrorFor}
              openStoredFile={openStoredFile}
              playbookPlacement={playbookPlacement}
              playbookSummary={playbookSummary}
              dock={
                <>
                  <ChatSupportArea
                    activeId={activeId}
                    title={current?.title ?? null}
                    cards={cards}
                    messages={messages}
                    onReply={() => fillComposer(t("support.replyPrefill"))}
                  />
                  <QuestionDock
                    turn={turn}
                    activeId={activeId}
                    busy={busy}
                    status={status}
                    decisionErrorFor={decisionErrorFor}
                    unanchoredDecision={lookups.unanchored(pendingDecision)}
                    unanchoredChoice={lookups.unanchored(pendingChoice)}
                    unanchoredForm={lookups.unanchored(pendingForm)}
                    showDraftConflict={showDraftConflict}
                    liveTest={liveTest}
                    showScheduleStep={showScheduleStep}
                    heldTarget={heldTarget}
                    targetWorkflowId={targetWorkflowId}
                    unsaved={resume?.unsaved}
                    readyAutomations={readyAutomations}
                    readySchedules={readySchedules}
                    questionOpen={Boolean(
                      pendingDecision || pendingChoice || pendingForm || pendingText,
                    )}
                    playbookNextAction={Boolean(
                      playbook?.next_action && playbookActionTargetFor(playbook.next_action),
                    )}
                  />
                </>
              }
            />
          </HandoverPageContext>

          <ChatComposerArea
            turn={turn}
            conversationFailed={conversationFailed}
            busy={busy}
            status={status}
            runScope={run ? t("chat.taskRun.scope") : null}
            composerHint={composerHint}
            initialInput={selection.kind === "new" ? initialPrompt : draftFor(selection, draftSeed)}
            autoSend={
              selection.kind === "new" &&
              seed.send &&
              session.permissions.includes("conversation:write")
            }
            pendingText={pendingText}
            attachments={attachments}
            setAttachments={setAttachments}
            setPreview={setPreview}
            restoreComposer={restoreComposer}
            budget={budget}
            models={conversationModel.selection}
            onModelChange={conversationModel.onChange}
            modelChanging={conversationModel.changing}
            usage={detail.data?.usage ?? null}
            sent={sent}
            keepHistory={!historyPaused(pendingForm)}
            starters={
              startersVisible({
                messages: messages.length,
                sending: sendPending,
                optimistic: showOptimistic,
                failed: conversationFailed,
                seeded: selection.kind === "new" && Boolean(initialPrompt),
              }) ? (
                <ChatStart onPick={fillComposer} />
              ) : null
            }
          />
        </div>
      </ChatLayout>

      <AttachmentPreviewSheet preview={preview} onClose={() => setPreview(null)} />

      <ConversationDialogs dialogs={dialogs} />
    </Page>
  );
}
