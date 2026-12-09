import { chatClock, chatDate, chatDayKey, chatDayKind, chatStamp } from "@ui/lib/chat-time";
import { useI18n, useUi } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";

const TAGS = { de: "de-DE", en: "en-US" } as const;

export function ChatTime({
  at,
  timeZone,
  align = "start",
  className,
  testId,
}: {
  at: string;
  timeZone: string;
  align?: "start" | "end";
  className?: string | undefined;
  testId?: string | undefined;
}) {
  const { lang } = useI18n();
  const tag = TAGS[lang];
  const clock = chatClock(at, tag, timeZone);
  if (!clock) return null;
  return (
    <p
      data-slot="chat-time"
      data-align={align}
      className={cn(
        "flex text-xs leading-4 text-muted-foreground",
        align === "end" ? "justify-end pe-10" : "ps-10",
        className,
      )}
      data-testid={testId}
    >
      <time dateTime={new Date(at).toISOString()} title={chatStamp(at, tag, timeZone)}>
        {clock}
      </time>
    </p>
  );
}

export function ChatDaySeparator({
  at,
  timeZone,
  className,
  testId,
}: {
  at: string;
  timeZone: string;
  className?: string | undefined;
  testId?: string | undefined;
}) {
  const { lang, t } = useI18n();
  const { now } = useUi();
  const tag = TAGS[lang];
  const day = chatDayKey(at, timeZone);
  if (!day) return null;
  const kind = chatDayKind(at, now(), timeZone);
  const date = chatDate(at, tag, timeZone);
  const label = kind === "date" ? date : t.chatTime[kind];
  return (
    <div
      data-slot="chat-day-separator"
      data-day={kind}
      className={cn("flex items-center gap-3 text-xs leading-4 text-muted-foreground", className)}
      data-testid={testId}
    >
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <time dateTime={day} title={kind === "date" ? undefined : date}>
        {label}
      </time>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}
