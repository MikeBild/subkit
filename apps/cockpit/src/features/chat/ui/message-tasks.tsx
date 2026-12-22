import { Pill } from "@ui/atoms/pill";
import { IconButton } from "@ui/molecules/icon-button";
import { BookPlus, ListChecks } from "lucide-react";
import { absolute, taskHref } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import { type MessageTask, taskChipState } from "../model/source-tasks";
import { answerableRun } from "../model/task-needs-you";
import { CHAT_INDENT } from "./rhythm";
import { TaskNeedsYou } from "./task-needs-you";

function TaskState({ task, testId }: { task: MessageTask; testId: string }) {
  const { t } = useI18n();
  const state = taskChipState(task.latest_run);
  return state ? (
    <span data-testid={`${testId}-${task.id}-state`}>
      <Pill tone={state.tone}>{t(state.label)}</Pill>
    </span>
  ) : null;
}

export function MessageTasks({
  tasks,
  testId,
  onCreateSkill,
}: {
  onCreateSkill?: () => void;
  tasks: readonly MessageTask[];
  testId: string;
}) {
  const { t } = useI18n();
  if (tasks.length === 0 && !onCreateSkill) return null;
  const asking = tasks.flatMap((task) => {
    const run = answerableRun(task.latest_run);
    return run ? [{ task, run }] : [];
  });
  return (
    <>
      <ul
        className={
          tasks.length === 0
            ? "absolute end-1 bottom-1 flex items-center"
            : `mt-1 flex min-h-8 flex-wrap items-center gap-2 ${CHAT_INDENT}`
        }
        aria-label={t("chat.message.actions")}
        data-testid={testId}
      >
        {tasks.map((task) => (
          <li key={task.id}>
            <a
              href={absolute(taskHref(task.id))}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid={`${testId}-${task.id}`}
            >
              <ListChecks aria-hidden="true" className="size-4 text-muted-foreground" />
              {t("chat.sourceTask", { name: task.name })}
              <TaskState task={task} testId={testId} />
            </a>
          </li>
        ))}
        {onCreateSkill && (
          <li className="opacity-0 transition-opacity group-hover/turn:opacity-100 group-focus-within/turn:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
            <IconButton
              label={t("kn.skills.fromAnswer")}
              size="icon-sm"
              variant="ghost"
              onClick={onCreateSkill}
              data-testid={`${testId}-create-skill`}
            >
              <BookPlus />
            </IconButton>
          </li>
        )}
      </ul>
      {asking.map(({ task, run }) => (
        <div
          key={run.id}
          className={`mt-2 ${CHAT_INDENT}`}
          data-testid={`${testId}-${task.id}-answer`}
        >
          <TaskNeedsYou
            conversationId={run.conversation_id}
            deadlineAt={run.deadline_at}
            nextStartAt={task.next_start_at}
          />
        </div>
      ))}
    </>
  );
}
