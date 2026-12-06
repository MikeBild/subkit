import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";

export const CHAT_COLUMN = "mx-auto w-full min-w-0 max-w-[760px]";

export function ChatColumn({
  className,
  testId,
  children,
}: {
  className?: string | undefined;
  testId?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className={cn("w-full px-4 sm:px-6", className)}>
      <div className={CHAT_COLUMN}>{children}</div>
    </div>
  );
}

export function ChatLayout({
  list,
  bar,
  details,
  listOpen,
  detailsOpen,
  onDismiss,
  testId,
  children,
}: {
  list: ReactNode;
  bar: ReactNode;
  details?: ReactNode;
  listOpen: boolean;
  detailsOpen: boolean;
  onDismiss?: (() => void) | undefined;
  testId?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const overlay = listOpen || (detailsOpen && Boolean(details));
  return (
    <div
      data-slot="chat-layout"
      data-testid={testId}
      data-list={listOpen ? "open" : "closed"}
      data-details={detailsOpen ? "open" : "closed"}
      className={cn(
        "relative grid h-full min-h-0 grid-cols-1",
        listOpen && detailsOpen && "md:grid-cols-[17rem_1fr] xl:grid-cols-[17rem_1fr_20rem]",
        listOpen && !detailsOpen && "md:grid-cols-[17rem_1fr]",
        !listOpen && detailsOpen && "lg:grid-cols-[1fr_20rem]",
      )}
    >
      {listOpen ? (
        <div
          data-slot="chat-layout-list"
          className="absolute inset-y-0 left-0 z-30 flex w-[min(19rem,88%)] min-h-0 flex-col border-r bg-background shadow-xl md:static md:z-auto md:w-auto md:shadow-none"
        >
          {list}
        </div>
      ) : null}
      <section className="flex min-h-0 min-w-0 flex-col">
        <div
          data-slot="chat-layout-bar"
          className="flex h-12 shrink-0 items-center gap-1.5 border-b bg-background/95 px-3 sm:px-4"
        >
          {bar}
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
      </section>
      {detailsOpen && details ? (
        <div
          data-slot="chat-layout-details"
          className={cn(
            "absolute inset-y-0 right-0 z-30 flex w-[min(20rem,92%)] min-h-0 shadow-xl",
            listOpen
              ? "xl:static xl:z-auto xl:w-auto xl:shadow-none"
              : "lg:static lg:z-auto lg:w-auto lg:shadow-none",
          )}
        >
          {details}
        </div>
      ) : null}
      {overlay && onDismiss ? (
        <button
          type="button"
          aria-label={t.common.close}
          tabIndex={-1}
          onClick={onDismiss}
          data-slot="chat-layout-scrim"
          className={cn(
            "absolute inset-0 z-20 bg-foreground/20",
            listOpen && !detailsOpen && "md:hidden",
            !listOpen && "lg:hidden",
            listOpen && detailsOpen && "xl:hidden",
          )}
        />
      ) : null}
    </div>
  );
}
