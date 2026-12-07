import { Button } from "@ui/atoms/button";
import { useI18n, useUi } from "@ui/lib/ui-context";
import { MessageSquareWarning } from "lucide-react";

export function ReportProblemButton({
  text,
  onReport,
  variant = "outline",
  className,
}: {
  text: string;
  onReport?: ((text: string) => void) | undefined;
  variant?: "outline" | "ghost" | "link";
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const ui = useUi();
  const report = onReport ?? ui.onReport;
  if (!report) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      className={className}
      onClick={() => report(text)}
    >
      <MessageSquareWarning aria-hidden />
      {t.report.label}
    </Button>
  );
}
