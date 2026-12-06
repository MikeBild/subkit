import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";

const LONG = 160;

export function LeadText({ text, testId }: { text: string; testId?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <span className="flex flex-col items-start gap-0.5" data-testid={testId}>
      <span className={open ? "break-words" : "line-clamp-2 break-words"}>{text}</span>
      {text.length > LONG ? (
        <button
          type="button"
          aria-expanded={open}
          data-testid={testId ? `${testId}-toggle` : undefined}
          className="text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setOpen(!open)}
        >
          {t(open ? "pattern.less" : "pattern.more")}
        </button>
      ) : null}
    </span>
  );
}
