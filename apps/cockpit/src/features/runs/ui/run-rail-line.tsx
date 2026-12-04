import { StatusRail, statusStateWord } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { useRunRail } from "../hooks/use-run-rail";

export function RunRailLine({
  runId,
  status,
  testId,
}: {
  runId: string;
  status: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const rail = useRunRail(runId, status, (index) =>
    t("workflowFlow.stepNumber", { number: index + 1 }),
  );
  const word = statusStateWord(t, rail.state);
  const label = rail.current
    ? `${word} · ${t("status.phase.step", {
        step: rail.current.number,
        total: rail.current.total,
        name: rail.current.name,
      })}`
    : word;
  return (
    <StatusRail
      state={rail.state}
      steps={rail.steps}
      label={label}
      size="xs"
      {...(testId ? { testId } : {})}
    />
  );
}
