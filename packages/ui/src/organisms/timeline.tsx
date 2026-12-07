import type { Tone } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import { StatusDot } from "@ui/atoms/status-dot";
import { useUi } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function dayKey(iso: string) {
  return iso.slice(0, 10);
}
export function dayLabel(iso: string, lang: "de" | "en", now: number = Date.now()) {
  const d = new Date(iso);
  const today = new Date(now);
  const y = new Date(now - 86400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return lang === "de" ? "Heute" : "Today";
  if (same(d, y)) return lang === "de" ? "Gestern" : "Yesterday";
  return new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(d);
}
export interface TimelineItem {
  id: string;
  at: string;
  tone: Tone;
  icon?: LucideIcon | undefined;
  content: ReactNode;
  highlight?: boolean | undefined;
  accent?: Tone | undefined;
  plain?: boolean | undefined;
  testId?: string | undefined;
  ref?: ((el: HTMLLIElement | null) => void) | undefined;
}

export interface TimelineDay {
  key: string;
  label: string;
}

const ACCENT: Record<Tone, string> = {
  success: "bg-success/15 text-success-ink",
  info: "bg-accent/10 text-info-ink",
  warning: "bg-warning/15 text-warning-ink",
  danger: "bg-destructive/10 text-destructive-ink",
  neutral: "bg-muted text-muted-foreground",
};
const GROUP_HEADING = "mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground";
const LIST =
  "relative space-y-3 before:absolute before:bottom-4 before:left-4 before:top-4 before:w-px before:bg-border";
const ITEM = "relative flex gap-4";
const NODE = "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full";
const FRAME = "rounded-xl border bg-card p-4";
const ROW = "flex items-start gap-3";
const PLAIN_ROW = "flex-col-reverse gap-1 sm:flex-row-reverse sm:gap-3";
const TIME = "shrink-0 font-mono text-xs text-muted-foreground";
const PLAIN_TIME = "sm:w-11 sm:pt-3 sm:text-right";

export function TimelineSkeleton({
  groups = 1,
  rows = 4,
  plain = false,
  boxed = false,
  heading = true,
  label,
  testId,
}: {
  groups?: number;
  rows?: number;
  plain?: boolean;
  boxed?: boolean;
  heading?: boolean;
  label: string;
  testId?: string | undefined;
}) {
  return (
    <div
      className="space-y-6"
      data-slot="timeline-skeleton"
      data-testid={testId}
      aria-busy="true"
      role="status"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: groups }, (_, group) => (
        <section key={group} aria-hidden>
          {heading ? <Skeleton className={cn(GROUP_HEADING, "h-3 w-28")} /> : null}
          <ol className={LIST}>
            {Array.from({ length: rows }, (_, row) => (
              <li key={row} className={ITEM}>
                <span className={cn(NODE, "bg-background")}>
                  <Skeleton className="size-8 rounded-full" />
                </span>
                <div className={cn("min-w-0 flex-1", !plain && FRAME)}>
                  <div className={cn(ROW, plain && PLAIN_ROW)}>
                    <div
                      className={cn(
                        "flex w-full min-w-0 flex-1 flex-col gap-1",
                        plain && boxed && "rounded-panel border bg-card px-3 py-2.5",
                      )}
                    >
                      <Skeleton className={cn("h-5", row % 2 ? "w-1/4" : "w-1/3")} />
                      <Skeleton className="h-4 w-56 max-w-full" />
                    </div>
                    <span className={cn(TIME, plain && PLAIN_TIME)}>
                      <Skeleton className="h-4 w-10" />
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

export function Timeline({
  items,
  lang,
  time,
  groupOf,
  testId,
  headingLevel = 3,
}: {
  items: TimelineItem[];
  lang: "de" | "en";
  time: (iso: string) => string;
  groupOf?: ((item: TimelineItem) => TimelineDay) | undefined;
  testId?: string | undefined;
  headingLevel?: 2 | 3;
}) {
  const { now } = useUi();
  const dayOf =
    groupOf ??
    ((item: TimelineItem) => ({
      key: dayKey(new Date(item.at).toISOString()),
      label: dayLabel(item.at, lang, now()),
    }));
  const groups: { key: string; label: string; items: TimelineItem[] }[] = [];
  for (const it of items) {
    const { key: k, label } = dayOf(it);
    const g = groups.find((x) => x.key === k);
    if (g) g.items.push(it);
    else groups.push({ key: k, label, items: [it] });
  }
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="space-y-6" data-slot="timeline" data-testid={testId}>
      {groups.map((g) => (
        <section key={g.key}>
          {g.label ? <Heading className={GROUP_HEADING}>{g.label}</Heading> : null}
          <ol className={LIST}>
            {g.items.map((it) => (
              <li
                key={it.id}
                data-testid={it.testId}
                ref={it.ref}
                tabIndex={it.highlight ? -1 : undefined}
                className={ITEM}
              >
                <span className={cn(NODE, it.accent ? ACCENT[it.accent] : "border bg-background")}>
                  {it.icon ? (
                    <it.icon
                      className={cn("size-4", !it.accent && "text-muted-foreground")}
                      aria-hidden
                    />
                  ) : null}
                  {it.accent ? null : (
                    <StatusDot
                      tone={it.tone}
                      className={cn(
                        "absolute -right-1 -top-1 ring-2 ring-background",
                        !it.icon && "static ring-0",
                      )}
                    />
                  )}
                </span>
                <div
                  className={cn(
                    "min-w-0 flex-1",
                    !it.plain && FRAME,
                    it.highlight && "border-accent ring-2 ring-accent/40",
                  )}
                >
                  <div className={cn(ROW, it.plain && PLAIN_ROW)}>
                    <div className="w-full min-w-0 flex-1">{it.content}</div>
                    <time className={cn(TIME, it.plain && PLAIN_TIME)} dateTime={it.at}>
                      {time(it.at)}
                    </time>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

export function TimelineRow({
  title,
  meta,
  aside,
  onOpen,
  label,
  testId,
}: {
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  onOpen?: (() => void) | undefined;
  label?: string | undefined;
  testId?: string | undefined;
}) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{title}</span>
        {meta ? <span className="block truncate text-xs text-muted-foreground">{meta}</span> : null}
      </span>
      {aside ? <span className="flex shrink-0 items-center gap-2">{aside}</span> : null}
      {onOpen ? (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : null}
    </>
  );
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      data-testid={testId ? `${testId}-open` : undefined}
      className="flex w-full items-center gap-3 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </button>
  ) : (
    <div className="flex items-center gap-3">{body}</div>
  );
}
