import { ChatBubble } from "@ui/molecules/chat-bubble";
import { ToolApprovalCard } from "@ui/organisms/tool-approval-card";
import { FileText } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { UiMessage } from "@/api/client";
import { MessageResponse } from "@/components/ai-elements/message";
import {
  resultRepeatsInput,
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
  type ToolPart,
} from "@/components/ai-elements/tool";
import {
  Bubble,
  BubbleContent,
  Button,
  Message,
  MessageContent,
  TechnicalDetails,
} from "@/components/cockpit/patterns";
import { AutomationToolCard } from "@/features/grants";
import { NoteResultCard, noteResultOf } from "@/features/notes";
import { useI18n } from "@/lib/i18n-context";
import { nameIdentifiers, type ResolvedIdentifier } from "@/lib/identifiers";
import { hideTechnicalIdentifiers } from "@/lib/presentation";
import {
  isStaleCall,
  isWorkflowRunTool,
  liveRunExecutionId,
  toolOutcomeKey,
  toolTier,
  workflowRefusalKey,
  workflowResultLink,
  workflowRunKind,
} from "@/lib/tool-presentation";
import { type ConversationAttachment, splitFileSentinels } from "../api/attachments";
import {
  type ChatApproval,
  type ChatApprovalOptions,
  recordedDecisionKey,
  withWorkflowName,
} from "../model/approval";
import { bubbleSide } from "../model/bubble-model";
import type { ChatChoice, ChoiceAnswer } from "../model/choice";
import { answerSources } from "../model/citations";
import type { DecisionFailure } from "../model/decision-failure";
import { type ExpiredRequest, expiredRequest } from "../model/expired-request";
import type { ChatForm } from "../model/form";
import {
  actionLabel,
  backgroundLabel,
  didNotRun,
  NO_SAVED_PREVIEWS,
  textFromPart,
} from "../model/labels";
import {
  type ChatInstruction,
  type ChatWorkflowRef,
  chatJudgeFindings,
  chatPreviewOutput,
  chatSensitivePreview,
} from "../model/preview-cards";
import { type ChatReauth, chatReauth } from "../model/reauth";
import { referencesFromPart } from "../model/references";
import { type AbstentionRepeat, abstained, abstentionOf, type RunRef } from "../model/run-approval";
import { messageAuthor } from "../model/session";
import {
  type FoldedItem,
  isQuestionStep,
  stepHasProblem,
  stepIsRunning,
  stepWasStopped,
} from "../model/steps";
import { isRunContinuation } from "../model/task-run";
import { chatSensitiveTestRun } from "../model/test-run";
import type { ChatText } from "../model/text";
import { patchCandidateId, toolNameOf, toolPartVerdict } from "../model/tool-parts";
import { groupMessageParts, type TranscriptGroup } from "../model/transcript";
import { ChatApprovalCard } from "./approval-card";
import { useChatAuthor } from "./author";
import { ChatCardBoundary, type ChatCardKind } from "./card-boundary";
import { ChatChoiceCard } from "./choice-card";
import { ChatExpiredRequestCard } from "./expired-request-card";
import { ChatFormCard } from "./form-card";
import { ChatJudgeFindingsCard } from "./judge-findings-card";
import { ChatMcpApp } from "./mcp-app";
import { MentionChips } from "./mention-picker";
import { CHAT_MARKDOWN_COMPONENTS } from "./message-link";
import { AttachmentChip, PatchProposalDiff, ResultLink } from "./parts";
import { ToolPolicyNote } from "./policy";
import { ChatReauthCard } from "./reauth-card";
import { CHAT_INDENT, CHAT_INNER_GAP } from "./rhythm";
import { RunApprovalCard } from "./run-approval-card";
import { ChatPreviewResultView, ChatRunResultCard } from "./run-result-card";
import { ChatSensitivePreviewCard } from "./sensitive-preview-card";
import { SourcesLine } from "./sources-line";
import { Receipt, StepGroup, type StepLine } from "./step-group";
import { ChatTestRunCard } from "./test-run-card";

export function ChatMessage({
  conversationId,
  message,
  messageIndex,
  pendingApprovalId,
  approval,
  choice,
  form,
  text = null,
  onForm,
  onChoice,
  answersQuestion = false,
  approvalBusy,
  busyCardId = null,
  approvalError,
  onApproval,
  onDecision,
  onReauth,
  askAgainCallId = null,
  onAskAgain = () => {},
  onAutomationAdjust,
  onInstruction,
  latestPreviewCallId = null,
  savedPreviews = NO_SAVED_PREVIEWS,
  liveReviews,
  nameFor,
  workflowNameFor,
  attachmentFor = () => null,
  onOpenFile = () => {},
  continued = false,
  items,
  actions,
  runApprovalFor = () => null,
  repeatedAbstention = () => null,
  onSuggest,
}: {
  runApprovalFor?: (toolCallId: string) => RunRef | null;
  repeatedAbstention?: (toolCallId: string) => AbstentionRepeat | null;
  onSuggest?: (text: string) => void;
  items?: readonly FoldedItem[];
  actions?: ReactNode;
  conversationId?: string;
  message: UiMessage;
  messageIndex: number;
  pendingApprovalId: string | null;
  approval: ChatApproval | null;
  choice: ChatChoice | null;
  form: ChatForm | null;
  text?: ChatText | null;
  onForm: (id: string, output: Record<string, unknown>) => void;
  onChoice: (id: string, answer: ChoiceAnswer) => void;
  answersQuestion?: boolean;
  approvalBusy: boolean;
  busyCardId?: string | null;
  approvalError: DecisionFailure | false;
  onApproval: (id: string, approved: boolean, options?: ChatApprovalOptions) => void;
  onDecision: (toolCallId: string, approved: boolean) => void;
  onReauth: (action: ChatReauth) => void;
  askAgainCallId?: string | null;
  onAskAgain?: (request: ExpiredRequest) => void;
  onAutomationAdjust: (workflowId: string) => void;
  onInstruction: (instruction: ChatInstruction) => void;
  latestPreviewCallId?: string | null;
  savedPreviews?: ReadonlyMap<string, ChatWorkflowRef>;
  liveReviews: ReadonlySet<string>;
  nameFor: (id: string) => ResolvedIdentifier | null;
  workflowNameFor: (slug: string) => string | null;
  attachmentFor?: (fileId: string) => ConversationAttachment | null;
  onOpenFile?: (fileId: string) => void;
  continued?: boolean;
}) {
  const { t } = useI18n();
  const author = useChatAuthor();
  const from = messageAuthor(message.role);
  const side = bubbleSide(message.role);
  let bubbles = 0;
  const bubble = (key: string, testId: string, body: ReactNode) => {
    const joined = continued || bubbles > 0;
    bubbles += 1;
    if (side === "system")
      return (
        <Bubble key={key} variant="ghost" align="start">
          <BubbleContent data-testid={testId}>{body}</BubbleContent>
        </Bubble>
      );
    return (
      <ChatBubble key={key} answer={side === "answer"} continued={joined} author={author}>
        <div className="min-w-0 [overflow-wrap:anywhere]" data-testid={testId}>
          {body}
        </div>
      </ChatBubble>
    );
  };
  const aside = (key: string, node: ReactNode) => (
    <div key={key} className={`${CHAT_INNER_GAP} min-w-0 ${CHAT_INDENT}`}>
      {node}
    </div>
  );
  if (isRunContinuation(message))
    return (
      <p
        className="flex items-center gap-3 text-xs text-muted-foreground"
        data-cockpit-ui="chat-run-continues"
        data-testid={`chat-message-${messageIndex}-continues`}
      >
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
        {t("chat.taskRun.continues")}
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
      </p>
    );
  const shown = (items ?? defaultItems(message.parts, pendingApprovalId)).filter(
    (item) =>
      item.kind !== "group" ||
      item.group.kind !== "part" ||
      Boolean(textFromPart(item.group.part)?.trim()),
  );
  if (shown.length === 0) return null;
  const sources = from === "assistant" ? answerSources(message) : { shown: [], more: 0 };
  return (
    <Message
      align="start"
      data-cockpit-ui="chat-message"
      data-action-scope="message"
      data-testid={`chat-message-${messageIndex}`}
      data-side={side}
      title={from === "assistant" ? (message.model ?? undefined) : undefined}
    >
      <MessageContent className="gap-0" data-testid={`chat-message-${messageIndex}-content`}>
        {from === "system" ? (
          <span
            className="text-xs text-muted-foreground"
            data-testid={`chat-message-${messageIndex}-role`}
          >
            {t("chat.role.system")}
          </span>
        ) : null}
        {answersQuestion ? (
          <span className="sr-only" data-testid={`chat-message-${messageIndex}-answer-to`}>
            {t("chat.text.answerTo")}
          </span>
        ) : null}
        {shown.map((item) => {
          if (item.kind === "steps")
            return aside(
              `${message.id}-${item.key}`,
              <ChatCardBoundary
                kind="activity"
                resetKey={item.tools.map((tool) => `${tool.toolCallId}:${tool.state}`).join("|")}
                testId={`chat-message-${messageIndex}-${item.key}-card`}
                render={() => renderSteps(item.tools, item.key)}
              />,
            );
          const group = item.group;
          const isText = group.kind === "part" && !recordedDecisionKey(group.part);
          if (isText) return renderGroup(group);
          return aside(
            `${message.id}-aside-${group.index}`,
            <ChatCardBoundary
              kind={cardKind(group)}
              resetKey={cardResetKey(group)}
              testId={`chat-message-${messageIndex}-card-${group.index}`}
              render={() => renderGroup(group)}
            />,
          );
        })}
        {sources.shown.length > 0
          ? aside(
              `${message.id}-sources`,
              <SourcesLine sources={sources} testId={`chat-message-${messageIndex}-sources`} />,
            )
          : null}
        {actions}
      </MessageContent>
    </Message>
  );

  function cardKind(group: TranscriptGroup): ChatCardKind {
    if (group.kind === "background") return "activity";
    if (group.kind === "part") return "decision";
    const id = group.tool.toolCallId;
    if (approval?.toolCallId === id) return "approval";
    if (choice?.toolCallId === id || form?.toolCallId === id || text?.toolCallId === id)
      return "question";
    return "result";
  }

  function cardResetKey(group: TranscriptGroup): string {
    if (group.kind === "background")
      return group.tools.map((tool) => `${tool.toolCallId}:${tool.state}`).join("|");
    if (group.kind === "part") return `part:${group.index}`;
    return `${group.tool.toolCallId}:${group.tool.state}`;
  }

  function renderGroup(group: TranscriptGroup): ReactNode {
    if (group.kind === "background") return renderSteps(group.tools, `bg-${group.index}`);
    if (group.kind === "part") {
      const raw = textFromPart(group.part);
      if (!raw) return null;
      const recorded = recordedDecisionKey(group.part);
      if (recorded)
        return (
          <Receipt
            key={`${message.id}-decision-${group.index}`}
            text={t("chat.receipt.decided", { verdict: t(recorded) })}
            testId={`chat-message-${messageIndex}-decision`}
          />
        );
      const split = from === "user" ? splitFileSentinels(raw) : { text: raw, fileIds: [] };
      const text = split.text;
      const mentions = from === "user" ? referencesFromPart(group.part) : null;
      const files =
        split.fileIds.length > 0 ? (
          <div
            key={`${message.id}-files-${group.index}`}
            className="flex flex-wrap gap-1.5"
            data-testid={`chat-message-${messageIndex}-files`}
          >
            {split.fileIds.map((fileId, index) => {
              const linked = attachmentFor(fileId);
              return (
                <AttachmentChip
                  key={fileId}
                  name={linked?.filename ?? t("chat.attachment.file")}
                  size={linked?.size_bytes}
                  icon={FileText}
                  onOpen={() => onOpenFile(fileId)}
                  testId={`chat-message-${messageIndex}-file-${index}`}
                />
              );
            })}
          </div>
        ) : null;
      if (!text && !files) return null;
      return bubble(
        `${message.id}-text-${group.index}`,
        `chat-message-${messageIndex}-text-${group.index}`,
        <>
          {!text ? null : mentions && mentions.references.length > 0 ? (
            <MentionChips
              text={text}
              references={mentions.references}
              unresolved={mentions.unresolved}
              hiddenLabel={t("tool.referenceHiddenInline")}
              testIdPrefix={`chat-message-${messageIndex}-text-${group.index}`}
            />
          ) : (
            <MessageResponse components={CHAT_MARKDOWN_COMPONENTS}>
              {nameIdentifiers(text, nameFor, t("tool.referenceHiddenInline"))}
            </MessageResponse>
          )}
          {files ? <div className={text ? "mt-2" : undefined}>{files}</div> : null}
        </>,
      );
    }
    const tool = group.tool;
    const partIndex = group.index;
    if (approval?.toolCallId === tool.toolCallId) {
      return (
        <ChatApprovalCard
          key={`${message.id}-approval-${partIndex}`}
          approval={withWorkflowName(approval, workflowNameFor)}
          conversationId={conversationId}
          busy={busyCardId === approval.id}
          locked={approvalBusy && busyCardId !== approval.id}
          error={approvalError}
          onDecision={onApproval}
          onAskAgain={onAskAgain}
          testId={`chat-message-${messageIndex}-approval`}
        />
      );
    }
    if (form?.toolCallId === tool.toolCallId)
      return (
        <ChatFormCard
          key={`${message.id}-form-${partIndex}`}
          form={form}
          busy={busyCardId === form.id}
          locked={approvalBusy && busyCardId !== form.id}
          error={approvalError}
          onAnswer={onForm}
          testId={`chat-message-${messageIndex}-form`}
        />
      );
    if (text?.toolCallId === tool.toolCallId)
      return (
        <div
          key={`${message.id}-question-${partIndex}`}
          className="rounded-xl bg-secondary px-4 py-3 text-sm"
          data-testid={`chat-message-${messageIndex}-question`}
        >
          <MessageResponse components={CHAT_MARKDOWN_COMPONENTS}>
            {nameIdentifiers(text.question, nameFor, t("tool.referenceHiddenInline"))}
          </MessageResponse>
        </div>
      );
    if (choice?.toolCallId === tool.toolCallId) {
      return (
        <ChatChoiceCard
          key={`${message.id}-choice-${partIndex}`}
          choice={choice}
          busy={busyCardId === choice.id}
          locked={approvalBusy && busyCardId !== choice.id}
          error={approvalError}
          onAnswer={onChoice}
          testId={`chat-message-${messageIndex}-choice`}
        />
      );
    }
    if (liveReviews.has(tool.toolCallId))
      return (
        <AutomationToolCard
          key={`${message.id}-automation-${partIndex}`}
          tool={tool}
          conversationId={conversationId}
          onAdjust={onAutomationAdjust}
        />
      );
    const expired = askAgainCallId === tool.toolCallId ? expiredRequest(tool) : null;
    if (expired)
      return (
        <ChatExpiredRequestCard
          key={`${message.id}-ask-again-${partIndex}`}
          request={expired}
          busy={approvalBusy}
          onAskAgain={onAskAgain}
          testId={`chat-message-${messageIndex}-ask-again`}
        />
      );
    const reauth = chatReauth(tool, window.location.origin);
    if (reauth)
      return (
        <ChatReauthCard
          key={`${message.id}-reauth-${partIndex}`}
          action={reauth}
          connectorName={nameFor(reauth.connectorId)?.label || reauth.label || null}
          pending={Boolean(approval || choice || form)}
          busy={approvalBusy}
          onRenew={onReauth}
        />
      );
    const noteResult = noteResultOf(toolNameOf(tool), tool.state, tool.output);
    if (noteResult)
      return (
        <NoteResultCard
          key={`${message.id}-note-result-${partIndex}`}
          result={noteResult}
          testId={`chat-message-${messageIndex}-note-result-${partIndex}`}
        />
      );
    const sensitiveTestRun = chatSensitiveTestRun(tool);
    if (sensitiveTestRun)
      return (
        <ChatTestRunCard
          key={`${message.id}-test-run-${partIndex}`}
          run={sensitiveTestRun}
          saved={savedPreviews.get(tool.toolCallId) ?? null}
          latest={tool.toolCallId === latestPreviewCallId}
        />
      );
    const sensitivePreview = chatSensitivePreview(tool);
    if (sensitivePreview)
      return (
        <ChatSensitivePreviewCard
          key={`${message.id}-preview-${partIndex}`}
          preview={sensitivePreview}
          saved={savedPreviews.get(tool.toolCallId) ?? null}
          testId={`chat-message-${messageIndex}-preview-${partIndex}`}
        />
      );
    const judgeFindings = chatJudgeFindings(tool);
    if (judgeFindings)
      return (
        <ChatJudgeFindingsCard
          key={`${message.id}-findings-${partIndex}`}
          findings={judgeFindings}
          disabled={
            approvalBusy ||
            Boolean(approval || choice || form) ||
            tool.toolCallId !== latestPreviewCallId
          }
          onInstruction={onInstruction}
          testId={`chat-message-${messageIndex}-findings-${partIndex}`}
        />
      );
    if (abstained(tool)) return renderAbstention(tool, partIndex);
    const meta = toolMeta(tool);
    const question = questionText(tool, t("tool.referenceHiddenInline"));
    if (isQuestionStep(tool) && meta.outcomeKey !== null) {
      const text = question
        ? meta.outcomeKey === "chat.outcome.answered"
          ? t("chat.receipt.answered", { question: question.short })
          : `${t(meta.outcomeKey)}: ${question.short}`
        : t(meta.outcomeKey);
      return (
        <Receipt
          key={`${message.id}-asked-${partIndex}`}
          text={text}
          detail={question && question.short !== question.full ? question.full : null}
          testId={`chat-message-${messageIndex}-asked-${partIndex}`}
        />
      );
    }
    if (tool.state === "approval-requested")
      return (
        <Fragment key={`${message.id}-tool-${partIndex}`}>
          <Tool defaultOpen data-testid={`chat-message-${messageIndex}-tool-${partIndex}`}>
            <ToolHeader
              type="dynamic-tool"
              state={tool.state}
              toolName={toolNameOf(tool)}
              title={meta.title}
              outcomeKey={meta.headerOutcomeKey}
              data-testid={`chat-message-${messageIndex}-tool-${partIndex}-toggle`}
            />
            <ToolContent>{toolDetails(tool, partIndex, meta)}</ToolContent>
          </Tool>
          <ToolPolicyNote
            conversationId={conversationId}
            toolCallId={tool.toolCallId}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-policy`}
          />
        </Fragment>
      );
    const results = toolResults(tool, partIndex, meta);
    if (results) return results;
    return renderSteps([tool], `tool-${partIndex}`);
  }

  function renderAbstention(tool: ToolPart, partIndex: number): ReactNode {
    const target = runApprovalFor(tool.toolCallId);
    const testId = `chat-message-${messageIndex}-cannot-help-${partIndex}`;
    const abstention = abstentionOf(tool);
    const repeat = repeatedAbstention(tool.toolCallId);
    const reason = repeat?.reason ? null : abstention.reason;
    const suggestion = repeat?.suggestion ? null : abstention.suggestion;
    return (
      <div
        key={`${message.id}-cannot-help-${partIndex}`}
        className="grid gap-2"
        data-testid={testId}
      >
        {repeat?.reason ? null : (
          <p className="text-sm" data-testid={`${testId}-line`}>
            {reason ?? t("tool.cannotHelp.line")}
          </p>
        )}
        {suggestion ? (
          <div className="grid justify-items-start gap-1" data-testid={`${testId}-suggestion`}>
            <p className="text-xs font-medium text-muted-foreground">
              {t("tool.cannotHelp.suggestion")}
            </p>
            {onSuggest ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-8 justify-start whitespace-normal py-1.5 text-left text-sm"
                aria-label={t("tool.cannotHelp.useSuggestion", { text: suggestion })}
                data-testid={`${testId}-suggestion-use`}
                onClick={() => onSuggest(suggestion)}
              >
                {suggestion}
              </Button>
            ) : (
              <p className="text-sm">{suggestion}</p>
            )}
          </div>
        ) : null}
        {target ? <RunApprovalCard target={target} testId={`${testId}-approval`} /> : null}
        <TechnicalDetails testId={`${testId}-technical`}>
          <ToolOutput output={tool.output} errorText={tool.errorText} />
        </TechnicalDetails>
      </div>
    );
  }

  function toolMeta(tool: ToolPart) {
    const name = toolNameOf(tool);
    const verdict = toolPartVerdict(tool);
    const stale = isStaleCall({
      messageCreatedAt: message.created_at,
      hasResult:
        tool.state === "output-available" ||
        tool.state === "output-error" ||
        tool.state === "output-denied",
      isStreaming: false,
      now: Date.now(),
    });
    const answeredQuestion = isQuestionStep(tool) && verdict.outcome === "ok";
    const choiceStatus =
      tool.type === "dynamic-tool"
        ? (tool.output as { status?: string } | undefined)?.status
        : null;
    const outcomeKey =
      choiceStatus === "timeout"
        ? "chat.choice.expired"
        : choiceStatus === "cancelled"
          ? "chat.choice.cancelled"
          : answeredQuestion
            ? "chat.outcome.answered"
            : toolOutcomeKey({
                confirmationState: verdict.confirmationState,
                outcome: verdict.outcome,
                stale,
              });
    const notRun = didNotRun(verdict);
    const runKind = notRun || !isWorkflowRunTool(name) ? null : workflowRunKind(tool.output);
    const refusalKey = runKind === "refused" ? workflowRefusalKey(tool.output) : null;
    return {
      name,
      verdict,
      stale,
      outcomeKey,
      headerOutcomeKey: refusalKey ?? outcomeKey,
      runKind,
      title: actionLabel(t, name, notRun, workflowNameFor, runKind, stale, tool.output),
    } as const;
  }

  function toolDetails(tool: ToolPart, partIndex: number, meta: ReturnType<typeof toolMeta>) {
    const candidateId = patchCandidateId(tool);
    return (
      <>
        {meta.stale && (
          <p
            className="text-muted-foreground text-sm"
            data-testid={`chat-message-${messageIndex}-tool-${partIndex}-stale`}
          >
            {t("tool.stale.description")}
          </p>
        )}
        {resultRepeatsInput(tool.input, tool.output) ? null : <ToolInput input={tool.input} />}
        {candidateId && (
          <PatchProposalDiff
            candidateId={candidateId}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-diff`}
          />
        )}
        {tool.approval && tool.state === "approval-requested" ? (
          <ToolApprovalCard
            testId={`chat-message-${messageIndex}-tool-${partIndex}`}
            title={t("chat.approval.review")}
            labels={{
              approve: t("chat.approval.approve"),
              decline: t("chat.approval.decline"),
            }}
            showPending={false}
            footnote={null}
            onDecision={(allow) => onDecision(tool.toolCallId, allow)}
          />
        ) : null}
        <ToolOutput output={tool.output} errorText={tool.errorText} />
        <ChatMcpApp
          conversationId={conversationId}
          callId={tool.toolCallId}
          toolName={meta.name}
          succeeded={tool.state === "output-available"}
        />
      </>
    );
  }

  function toolResults(
    tool: ToolPart,
    partIndex: number,
    meta: ReturnType<typeof toolMeta>,
  ): ReactNode {
    const resultLink =
      tool.type === "dynamic-tool" && meta.verdict.outcome === "ok"
        ? workflowResultLink(tool.output)
        : null;
    const liveRunId = meta.runKind === "live" ? liveRunExecutionId(tool.output) : null;
    const runApproval = runApprovalFor(tool.toolCallId);
    const preview = chatPreviewOutput(tool);
    if (!resultLink && !liveRunId && !runApproval && !preview) return null;
    return (
      <div key={`${message.id}-result-${partIndex}`} className="grid gap-3">
        {resultLink ? (
          <ResultLink
            link={resultLink}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-link`}
          />
        ) : null}
        {runApproval ? (
          <RunApprovalCard
            target={runApproval}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-run-approval`}
          />
        ) : null}
        {liveRunId ? (
          <ChatRunResultCard
            executionId={liveRunId}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-result`}
            onFix={() => onInstruction({ message: t("remedy.chatPrompt"), references: [] })}
          />
        ) : null}
        {preview ? (
          <ChatPreviewResultView
            output={preview.output}
            executionId={preview.executionId}
            testId={`chat-message-${messageIndex}-tool-${partIndex}-preview-result`}
          />
        ) : null}
      </div>
    );
  }

  function renderSteps(tools: readonly ToolPart[], key: string): ReactNode {
    const lines: StepLine[] = tools.map((tool) => {
      const meta = toolMeta(tool);
      const running = stepIsRunning(tool);
      const problem = stepHasProblem(tool);
      const stopped = stepWasStopped(tool);
      const quiet = meta.headerOutcomeKey === null || meta.headerOutcomeKey === "tool.outcome.done";
      const background = toolTier(meta.name) === "background";
      return {
        key: tool.toolCallId,
        label: running && background ? backgroundLabel(t, meta.name, true) : meta.title,
        state: problem
          ? "problem"
          : stopped
            ? "stopped"
            : running
              ? "running"
              : didNotRun(meta.verdict)
                ? "skipped"
                : quiet
                  ? "ok"
                  : "neutral",
        outcome: stopped
          ? t("chat.steps.stopped")
          : quiet || !meta.headerOutcomeKey
            ? null
            : t(meta.headerOutcomeKey),
        testId: `chat-message-${messageIndex}-step-${tool.toolCallId}`,
        details: background ? null : toolDetails(tool, 0, meta),
      };
    });
    const watched = tools.filter((tool) => toolTier(toolNameOf(tool)) !== "background");
    return (
      <StepGroup
        key={`${message.id}-${key}`}
        steps={lines}
        testId={`chat-message-${messageIndex}-${key}`}
        after={watched.map((tool) => (
          <ToolPolicyNote
            key={tool.toolCallId}
            conversationId={conversationId}
            toolCallId={tool.toolCallId}
            testId={`chat-message-${messageIndex}-tool-${tool.toolCallId}-policy`}
          />
        ))}
      />
    );
  }
}

function defaultItems(parts: readonly unknown[], pendingApprovalId: string | null): FoldedItem[] {
  return groupMessageParts(parts, pendingApprovalId).map((group) => ({ kind: "group", group }));
}

const QUESTION_SHORT = 90;

function questionText(tool: ToolPart, hidden: string): { short: string; full: string } | null {
  const input = tool.input as { question?: unknown } | undefined;
  const raw = typeof input?.question === "string" ? input.question.trim() : "";
  if (!raw) return null;
  const full = hideTechnicalIdentifiers(raw, hidden);
  const line = full.replace(/\s+/g, " ");
  return {
    short: line.length > QUESTION_SHORT ? `${line.slice(0, QUESTION_SHORT - 1).trimEnd()}…` : line,
    full,
  };
}
