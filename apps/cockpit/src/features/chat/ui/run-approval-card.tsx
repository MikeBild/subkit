import { contextualHref } from "@/app/installation-context";
import { absolute, taskHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button, ChatCard } from "@/components/cockpit/patterns";
import { useTask } from "@/features/tasks";
import { useI18n } from "@/lib/i18n-context";
import type { RunRef } from "../model/run-approval";
import { useRunOfConversation } from "./task-run-line";

export function waitsForRunApproval(
  run: { state: string; waiting_reason?: string | null } | null | undefined,
): boolean {
  return run?.state === "waiting" && run.waiting_reason === "approval";
}

export function RunApprovalCardView({
  name,
  href,
  testId,
}: {
  name: string | null;
  href: string;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <ChatCard
      testId={testId}
      title={t("chat.runApproval.title")}
      line={name ? t("chat.runApproval.task", { name }) : null}
      action={
        <Button asChild className="w-full sm:w-auto">
          <a href={contextualHref(href)} data-testid={`${testId}-open`}>
            {t("chat.runApproval.open")}
          </a>
        </Button>
      }
    />
  );
}

/** Shows the card only while the run really waits for the person's go-ahead. */
export function RunApprovalCard({ target, testId }: { target: RunRef; testId: string }) {
  const { permissions } = useSession();
  const run = useRunOfConversation(target.taskRunId, permissions);
  const task = useTask(target.taskId, permissions.includes("task:read"));
  if (!waitsForRunApproval(run.data)) return null;
  return (
    <RunApprovalCardView
      name={task.data?.name?.trim() || null}
      href={absolute(taskHref(target.taskId))}
      testId={testId}
    />
  );
}
