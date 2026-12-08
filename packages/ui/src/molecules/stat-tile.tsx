import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  type DeltaGood,
  type DeltaTone,
  deltaOf,
  deltaTone,
  formatVizValue,
  type VizValueFormat,
} from "@ui/lib/viz";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { Sparkline } from "./charts";

export interface StatTileData extends VizValueFormat {
  label: string;
  value: number | null;
  previous?: number | undefined;
  previousLabel?: string | undefined;
  good?: DeltaGood | undefined;
  trend?: readonly number[] | undefined;
  target?: number | undefined;
}

const DELTA_CLASS = {
  good: "text-success-ink",
  bad: "text-destructive-ink",
  neutral: "text-muted-foreground",
} as const satisfies Record<DeltaTone, string>;

const DELTA_ICON = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight } as const;

export function StatTile({
  stat,
  className,
}: {
  stat: StatTileData;
  className?: string | undefined;
}) {
  const { t, lang } = useI18n();
  const fmt = (value: number) => formatVizValue(value, lang, stat, true);
  const delta = deltaOf(stat.value, stat.previous);
  const tone = delta ? deltaTone(delta.direction, stat.good) : "neutral";
  const Arrow = delta ? DELTA_ICON[delta.direction] : null;
  const change = delta
    ? delta.ratio === null
      ? `${delta.change > 0 ? "+" : ""}${fmt(delta.change)}`
      : `${delta.ratio > 0 ? "+" : ""}${formatVizValue(delta.ratio, lang, { format: { style: "percent", digits: 1 } })}`
    : "";
  const trend = stat.trend && stat.trend.length > 1 ? stat.trend : null;
  return (
    <div
      data-slot="stat-tile"
      className={cn("flex min-w-0 flex-col gap-1 rounded-panel border bg-card p-3", className)}
    >
      <p className="line-clamp-2 break-words text-xs text-muted-foreground" title={stat.label}>
        {stat.label}
      </p>
      <p className="truncate text-2xl font-semibold leading-8">
        {stat.value === null ? "–" : fmt(stat.value)}
      </p>
      {delta && Arrow ? (
        <p className={cn("flex min-w-0 items-center gap-1 text-xs", DELTA_CLASS[tone])}>
          <Arrow aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">{t.viz.delta[delta.direction]}</span>
          <span className="shrink-0 font-medium tabular-nums">{change}</span>
          <span className="truncate text-muted-foreground">
            {stat.previousLabel ?? t.viz.previous}
          </span>
        </p>
      ) : null}
      {stat.target !== undefined ? (
        <p className="truncate text-xs text-muted-foreground">
          {t.viz.target} {fmt(stat.target)}
          {stat.value !== null && stat.target !== 0
            ? ` · ${formatVizValue((stat.value / stat.target) * 100, lang, { format: { style: "percent", digits: 0 } })}`
            : ""}
        </p>
      ) : null}
      {trend ? (
        <Sparkline
          data={trend}
          emphasis
          className="mt-1 h-6"
          label={t.viz.trend(fmt(trend[0] ?? 0), fmt(trend[trend.length - 1] ?? 0))}
        />
      ) : null}
    </div>
  );
}

export function StatRow({
  stats,
  label,
  className,
}: {
  stats: readonly StatTileData[];
  label?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <ul
      aria-label={label}
      data-slot="stat-row"
      className={cn(
        "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2",
        className,
      )}
    >
      {stats.map((stat, index) => (
        <li key={`${stat.label}-${index}`} className="min-w-0">
          <StatTile stat={stat} className="h-full" />
        </li>
      ))}
    </ul>
  );
}
