import { cn } from "@ui/lib/utils";
import { BookOpen, ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { absolute } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import { type AnswerSources, sourceDisplay } from "../model/citations";
import { CHAT_QUIET_ROW } from "./rhythm";

/** The answer's sources, folded into one quiet toggle under the answer. */
export function SourcesLine({
  sources,
  testId,
  defaultOpen = false,
}: {
  sources: AnswerSources;
  testId: string;
  defaultOpen?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  if (sources.shown.length === 0) return null;
  return (
    <div className="min-w-0" data-cockpit-ui="chat-sources" data-testid={testId}>
      <button
        type="button"
        className={cn(
          CHAT_QUIET_ROW,
          "rounded-sm text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        )}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        data-testid={`${testId}-toggle`}
      >
        <BookOpen aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{t("chat.sources.toggle", { count: sources.shown.length + sources.more })}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      </button>
      <ul
        id={listId}
        hidden={!open}
        className="ms-1.5 mt-1 grid gap-0.5 border-s ps-3 text-xs text-muted-foreground"
        data-testid={`${testId}-list`}
      >
        {sources.shown.map((source, index) => {
          const shown = sourceDisplay(source);
          const label = shown.text ?? t("chat.sources.unnamed");
          return (
            <li key={source.key} className="min-w-0 truncate">
              {shown.href ? (
                <a
                  className="underline underline-offset-2 hover:text-foreground"
                  data-testid={`${testId}-${index}`}
                  href={shown.external ? shown.href : absolute(shown.href)}
                  {...(shown.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {label}
                </a>
              ) : (
                <span data-testid={`${testId}-${index}`}>{label}</span>
              )}
            </li>
          );
        })}
        {sources.more > 0 ? <li>{t("chat.sources.more", { count: sources.more })}</li> : null}
      </ul>
    </div>
  );
}
