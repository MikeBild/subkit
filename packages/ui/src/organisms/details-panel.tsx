import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { IconButton } from "@ui/molecules/icon-button";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export interface DetailsSection {
  id: string;
  title: string;
  content: ReactNode;
}

export function DetailsPanel({
  title,
  sections = [],
  onClose,
  className,
  id,
  testId,
  children,
}: {
  title?: string | undefined;
  sections?: readonly DetailsSection[] | undefined;
  onClose?: (() => void) | undefined;
  className?: string | undefined;
  id?: string | undefined;
  testId?: string | undefined;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const heading = title ?? t.details.title;
  return (
    <aside
      id={id}
      aria-label={heading}
      data-slot="details-panel"
      data-testid={testId}
      onKeyDown={(event) => {
        if (!onClose || event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
      className={cn("flex min-h-0 w-full flex-col border-l bg-background", className)}
    >
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <h2 className="flex-1 text-base font-semibold">{heading}</h2>
        {onClose ? (
          <IconButton label={t.details.close} data-testid="details-close" onClick={onClose}>
            <X />
          </IconButton>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        {sections.map((section) => (
          <section
            key={section.id}
            aria-labelledby={`details-${section.id}`}
            className="flex flex-col gap-2"
          >
            <h3
              id={`details-${section.id}`}
              className="text-xs font-semibold text-muted-foreground"
            >
              {section.title}
            </h3>
            <div className="text-sm">{section.content}</div>
          </section>
        ))}
        {children}
      </div>
    </aside>
  );
}
