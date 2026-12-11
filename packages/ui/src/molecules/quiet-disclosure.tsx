"use client";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@ui/atoms/collapsible";
import { cn } from "@ui/lib/utils";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export const QUIET_DISCLOSURE_TRIGGER =
  "sk-quiet-disclosure group/quiet -ml-1 inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-(--sk-dur-fast) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const QUIET_DISCLOSURE_CHEVRON =
  "size-3.5 shrink-0 transition-transform duration-(--sk-dur-base) ease-(--sk-ease-standard)";

export function QuietDisclosure({
  label,
  defaultOpen = false,
  open,
  onOpenChange,
  testId,
  className,
  children,
}: {
  label: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  testId?: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
      className={className}
      data-slot="quiet-disclosure"
      data-testid={testId}
    >
      <CollapsibleTrigger
        className={QUIET_DISCLOSURE_TRIGGER}
        data-testid={testId ? `${testId}-toggle` : undefined}
      >
        <ChevronRight
          aria-hidden="true"
          className={cn(QUIET_DISCLOSURE_CHEVRON, "group-data-[state=open]/quiet:rotate-90")}
        />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="sk-collapsible overflow-hidden">
        <div className="pt-2">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
