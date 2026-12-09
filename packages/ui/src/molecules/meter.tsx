import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  type MeterLevel,
  type MeterThresholds,
  meterLevel,
  meterRatio,
  type VizValueFormat,
  vizFormatter,
} from "@ui/lib/viz";
import { AlertTriangle, Check, OctagonAlert } from "lucide-react";

export interface MeterData extends VizValueFormat {
  label: string;
  value: number;
  max: number;
  kind?: "quota" | "progress" | undefined;
  thresholds?: MeterThresholds | undefined;
}

const FILL = {
  ok: "bg-accent",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const satisfies Record<MeterLevel, string>;
const TRACK = {
  ok: "bg-accent/15",
  warning: "bg-warning/20",
  danger: "bg-destructive/15",
} as const satisfies Record<MeterLevel, string>;
const INK = {
  ok: "text-muted-foreground",
  warning: "text-warning-ink",
  danger: "text-destructive-ink",
} as const satisfies Record<MeterLevel, string>;
const ICON = { ok: Check, warning: AlertTriangle, danger: OctagonAlert } as const;

export function Meter({ meter, className }: { meter: MeterData; className?: string | undefined }) {
  const { t, lang } = useI18n();
  const quota = (meter.kind ?? "quota") === "quota";
  const level: MeterLevel = quota ? meterLevel(meter.value, meter.max, meter.thresholds) : "ok";
  const ratio = meterRatio(meter.value, meter.max);
  const fmt = vizFormatter([meter.value, meter.max], lang, meter);
  const text = t.viz.of(fmt(meter.value), fmt(meter.max));
  const Icon = ICON[level];
  return (
    <div
      data-slot="meter"
      data-level={level}
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
        <span className="min-w-0 truncate font-medium">{meter.label}</span>
        <span className={cn("flex min-w-0 items-center gap-1", INK[level])}>
          {quota && level !== "ok" ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
          <span className="truncate tabular-nums">
            {text}
            {quota && level !== "ok" ? ` · ${t.viz.level[level]}` : ""}
          </span>
        </span>
      </div>
      <meter
        className="sr-only"
        min={0}
        max={meter.max}
        value={Math.min(meter.value, meter.max)}
        aria-label={meter.label}
        aria-valuetext={quota ? `${text}, ${t.viz.level[level]}` : text}
      >
        {text}
      </meter>
      <div aria-hidden className={cn("h-2 w-full overflow-hidden rounded-full", TRACK[level])}>
        <div
          className={cn("h-full rounded-full transition-[width]", FILL[level])}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}

export function MeterList({
  meters,
  label,
  className,
}: {
  meters: readonly MeterData[];
  label?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <ul
      aria-label={label}
      data-slot="meter-list"
      className={cn("flex min-w-0 flex-col gap-3", className)}
    >
      {meters.map((meter, index) => (
        <li key={`${meter.label}-${index}`} className="min-w-0">
          <Meter meter={meter} />
        </li>
      ))}
    </ul>
  );
}
