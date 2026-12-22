import { Button } from "@ui/atoms/button";
import { Input } from "@ui/atoms/input";
import { Skeleton } from "@ui/atoms/skeleton";
import { Textarea } from "@ui/atoms/textarea";
import { useId, useState } from "react";
import { absolute, conversationHref } from "@/app/links";
import { useSession } from "@/app/session";
import { ChatCard } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { useConversation } from "../hooks/conversation";
import { useChatQuestions } from "../hooks/questions";
import { useTaskAnswer } from "../hooks/task-answer";
import { decisionFailure } from "../model/decision-failure";
import { answerProblem, answerUntil } from "../model/task-needs-you";
import { type ChatText, textAnswerAcceptable } from "../model/text";
import { ChatApprovalCard } from "./approval-card";
import { ChatChoiceCard } from "./choice-card";
import { ChatFormCard } from "./form-card";

function TextAnswer({
  text,
  busy,
  failed,
  onAnswer,
}: {
  text: ChatText;
  busy: boolean;
  failed: boolean;
  onAnswer: (value: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(text.initialValue ?? "");
  const fieldId = useId();
  const formId = useId();
  const Field = text.multiline ? Textarea : Input;
  return (
    <ChatCard
      testId="task-answer-text"
      title={text.question}
      action={
        <Button
          type="submit"
          form={formId}
          disabled={busy || !textAnswerAcceptable(text, value)}
          data-testid="task-answer-text-send"
        >
          {t("chat.taskAnswer.send")}
        </Button>
      }
    >
      <form
        id={formId}
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && textAnswerAcceptable(text, value)) onAnswer(value.trim());
        }}
      >
        <label htmlFor={fieldId} className="text-sm font-medium">
          {t("chat.taskAnswer.label")}
        </label>
        <Field
          id={fieldId}
          value={value}
          placeholder={text.placeholder}
          disabled={busy}
          onChange={(event) => setValue(event.target.value)}
          data-testid="task-answer-text-field"
        />
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            {t("chat.taskAnswer.failed")}
          </p>
        ) : null}
      </form>
    </ChatCard>
  );
}

export function TaskNeedsYou({
  conversationId,
  deadlineAt,
  nextStartAt,
  onAnswered,
}: {
  conversationId: string;
  deadlineAt?: string | null | undefined;
  nextStartAt?: string | null | undefined;
  onAnswered?: () => void;
}) {
  const { t, dateTime } = useI18n();
  const { permissions } = useSession();
  const { detail } = useConversation(conversationId);
  const { pendingDecision, pendingChoice, pendingForm, pendingText } = useChatQuestions(
    detail.data,
  );
  const { accepted, answer } = useTaskAnswer(conversationId, onAnswered);
  const asked = pendingDecision ?? pendingChoice ?? pendingForm ?? pendingText;
  const question = asked && asked.id !== accepted ? asked : null;
  const sent = accepted !== null && !question;
  const problem =
    answer.error && answer.variables?.id !== accepted
      ? answerProblem(answer.error, decisionFailure)
      : null;
  const error = problem === null || problem === "closed" ? false : problem;
  const busy = answer.isPending && answer.variables?.id !== accepted;
  const until = answerUntil({ expiresAt: question?.expiresAt ?? null, deadlineAt, nextStartAt });
  const openLink = (
    <Button asChild variant="outline" size="sm" className="justify-self-start">
      <a href={absolute(conversationHref(conversationId))} data-testid="task-answer-open">
        {t("chat.taskAnswer.open")}
      </a>
    </Button>
  );
  if (detail.isPending)
    return <Skeleton className="h-24 w-full" data-testid="task-answer-loading" />;
  if (detail.isError)
    return (
      <div className="grid gap-2" data-testid="task-answer-unavailable">
        <p className="text-sm text-muted-foreground">{t("chat.taskAnswer.unavailable")}</p>
        {openLink}
      </div>
    );
  const here = permissions.includes("conversation:write") && !pendingDecision?.device;
  return (
    <section
      className="grid gap-2"
      aria-label={t("chat.taskAnswer.region")}
      data-testid="task-answer"
    >
      {busy || problem === "closed" || !question ? (
        <p role="status" className="text-sm text-muted-foreground" data-testid="task-answer-note">
          {t(
            busy
              ? "chat.taskAnswer.sending"
              : sent
                ? "chat.taskAnswer.sent"
                : "chat.taskAnswer.closed",
          )}
        </p>
      ) : null}
      {question && !here ? (
        <p className="text-sm" data-testid="task-answer-elsewhere">
          {t(pendingDecision?.device ? "chat.taskAnswer.device" : "chat.taskAnswer.noPermission")}
        </p>
      ) : null}
      {here && question && pendingDecision ? (
        <ChatApprovalCard
          approval={pendingDecision}
          conversationId={conversationId}
          busy={busy}
          error={error}
          onDecision={(id, confirmed, options) =>
            answer.mutate(
              options?.output
                ? { kind: "selection", id, output: options.output }
                : { kind: "approval", id, confirmed },
            )
          }
          testId="task-answer-approval"
        />
      ) : null}
      {here && question && pendingChoice ? (
        <ChatChoiceCard
          choice={pendingChoice}
          busy={busy}
          error={error}
          onAnswer={(id, choice) => answer.mutate({ kind: "choice", id, choice })}
          testId="task-answer-choice"
        />
      ) : null}
      {here && question && pendingForm ? (
        <ChatFormCard
          form={pendingForm}
          busy={busy}
          error={error}
          onAnswer={(id, output) => answer.mutate({ kind: "form", id, output })}
          testId="task-answer-form"
        />
      ) : null}
      {here && question && pendingText ? (
        <TextAnswer
          key={pendingText.id}
          text={pendingText}
          busy={busy}
          failed={error !== false}
          onAnswer={(text) => answer.mutate({ kind: "form", id: pendingText.id, output: { text } })}
        />
      ) : null}
      {question && until ? (
        <p className="text-xs text-muted-foreground" data-testid="task-answer-until">
          {t("chat.taskAnswer.until", { time: dateTime(until) })}
        </p>
      ) : null}
      {openLink}
    </section>
  );
}
