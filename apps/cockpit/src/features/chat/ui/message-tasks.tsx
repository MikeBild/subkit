import { ListChecks } from "lucide-react";
import { absolute, taskHref } from "@/app/links";
import { Button } from "@/components/cockpit/patterns/controls";
import { useI18n } from "@/lib/i18n-context";
import type { MessageTask } from "../model/source-tasks";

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
    <ul className="mt-1 flex flex-wrap justify-end gap-2" data-testid={testId}>
      {onCreateSkill && (
        <li>
          <Button
            data-testid={`${testId}-create-skill`}
            size="sm"
            variant="ghost"
            onClick={onCreateSkill}
          >
            {t("kn.skills.fromAnswer")}
          </Button>
        </li>
      )}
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
    </ul>
  );
}
