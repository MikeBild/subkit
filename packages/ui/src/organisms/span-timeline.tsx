import { useElementWidth } from "@ui/hooks/use-element-width";
import {
  STATUS_TONE,
  type StatusState,
  type StatusTone,
  statusWord,
} from "@ui/lib/status-vocabulary";
import {
  type TimeMark,
  type TimeSpan,
  timeDomain,
  timePercent,
  timeStep,
  timeTickFormat,
  timeTicks,
} from "@ui/lib/time-scale";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { vizLocale } from "@ui/lib/viz";
import { useRef } from "react";

export type { TimeMark, TimeSpan };

const BAR = {
  info: "bg-accent",
  accent: "bg-role-agent-ink",
  warn: "bg-warning",
  ok: "bg-success",
  error: "bg-destructive",
  neutral: "bg-muted-foreground/60",
} as const satisfies Record<StatusTone, string>;

const barClass = (status: StatusState | undefined) =>
  status ? BAR[STATUS_TONE[status]] : "bg-accent";

export function SpanTimeline({
  spans,
  marks = [],
  label,
  className,
}: {
  spans: readonly TimeSpan[];
  marks?: readonly TimeMark[];
  label: string;
  className?: string | undefined;
}) {
  const { t, lang } = useI18n();
  const frame = useRef<HTMLElement>(null);
  const width = useElementWidth(frame);
  const times = [
    ...spans.flatMap((span) => [Date.parse(span.start), Date.parse(span.end)]),
    ...marks.map((mark) => Date.parse(mark.at)),
  ];
  const domain = timeDomain(times);
  const lanes = [...new Set(spans.map((span) => span.lane))];
  const maxTicks = Math.max(2, Math.floor((width ?? 360) / 96));
  const ticks = domain ? timeTicks(domain, maxTicks) : [];
  const tickText = domain ? timeTickFormat(timeStep(domain, maxTicks), vizLocale(lang)) : String;
  const when = new Intl.DateTimeFormat(vizLocale(lang), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const at = (iso: string) => when.format(new Date(iso));
  const status = (state: StatusState | undefined) => (state ? ` (${statusWord(state, lang)})` : "");
  if (!domain)
    return (
      <figure aria-label={label} data-slot="span-timeline" className={cn("min-w-0", className)}>
        <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
          {t.viz.empty}
        </p>
      </figure>
    );
  return (
    <figure aria-label={label} data-slot="span-timeline" className={cn("min-w-0", className)}>
      <ul className="sr-only">
        {spans.map((span) => (
          <li key={span.id}>
            {`${span.lane} · ${t.viz.span(span.label, at(span.start), at(span.end))}${status(span.status)}`}
          </li>
        ))}
        {marks.map((mark) => (
          <li key={mark.id}>{`${at(mark.at)}: ${mark.label}${status(mark.status)}`}</li>
        ))}
      </ul>
      <div
        ref={(node) => {
          frame.current = node;
        }}
        aria-hidden
        className="flex w-full min-w-0 flex-col gap-2"
      >
        <div className="relative h-4 w-full border-b text-xs text-muted-foreground">
          {ticks.map((tick, index) => {
            const left = timePercent(tick, domain);
            return (
              <span
                key={tick}
                className="absolute top-0 whitespace-nowrap tabular-nums"
                style={
                  left > 85
                    ? { right: `${100 - left}%` }
                    : {
                        left: `${left}%`,
                        transform: index === 0 && left < 8 ? undefined : "translateX(-50%)",
                      }
                }
              >
                {tickText(tick)}
              </span>
            );
          })}
        </div>
        {marks.length > 0 ? (
          <div className="relative h-3 w-full">
            {marks.map((mark) => (
              <span
                key={mark.id}
                data-slot="time-mark"
                title={`${at(mark.at)}: ${mark.label}`}
                className={cn(
                  "absolute top-0.5 size-2.5 -translate-x-1/2 rounded-full ring-2 ring-background",
                  barClass(mark.status),
                )}
                style={{ left: `${timePercent(Date.parse(mark.at), domain)}%` }}
              />
            ))}
          </div>
        ) : null}
        {lanes.map((lane) => (
          <div key={lane} className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-xs font-medium">{lane}</span>
            <div className="relative h-4 w-full rounded-sm bg-muted/50">
              {spans
                .filter((span) => span.lane === lane)
                .map((span) => {
                  const left = timePercent(Date.parse(span.start), domain);
                  const right = timePercent(Date.parse(span.end), domain);
                  return (
                    <span
                      key={span.id}
                      data-slot="time-span"
                      title={`${t.viz.span(span.label, at(span.start), at(span.end))}${status(span.status)}`}
                      className={cn(
                        "absolute inset-y-0 min-w-0.5 rounded-[4px]",
                        barClass(span.status),
                      )}
                      style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}
                    />
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}
