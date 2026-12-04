import { IconButton } from "@ui/molecules/icon-button";
import { BookPlus, ListChecks } from "lucide-react";
import { absolute, taskHref } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import type { MessageTask } from "../model/source-tasks";
import { CHAT_INDENT } from "./rhythm";

/**
 * Quiet per-message actions under an answer: the tasks it created, and a skill action that
 * appears on hover or keyboard focus (always visible on touch devices).
 */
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
  return (
    <ul
      className={`mt-1 flex min-h-8 flex-wrap items-center gap-2 ${CHAT_INDENT}`}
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
  );
}
