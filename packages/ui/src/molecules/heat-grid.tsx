import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  calendarCells,
  formatVizDate,
  formatVizValue,
  seqStep,
  VIZ_SEQ,
  type VizCalendarSpec,
  type VizHeatmapSpec,
  vizLocale,
} from "@ui/lib/viz";

const cellColor = (step: number) => (step === 0 ? undefined : VIZ_SEQ[step - 1]);

function Scale({
  min,
  max,
  spec,
}: {
  min: number;
  max: number;
  spec: VizHeatmapSpec | VizCalendarSpec;
}) {
  const { lang } = useI18n();
  return (
    <div aria-hidden className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="tabular-nums">{formatVizValue(min, lang, spec, true)}</span>
      <span className="flex gap-0.5">
        <span className="size-3 rounded-[3px] bg-muted" />
        {VIZ_SEQ.map((color) => (
          <span key={color} className="size-3 rounded-[3px]" style={{ background: color }} />
        ))}
      </span>
      <span className="tabular-nums">{formatVizValue(max, lang, spec, true)}</span>
    </div>
  );
}

function range(values: readonly number[]) {
  const finite = values.filter(Number.isFinite);
  return finite.length === 0
    ? { min: 0, max: 0 }
    : { min: Math.min(0, ...finite), max: Math.max(...finite) };
}

function MatrixGrid({ spec, label }: { spec: VizHeatmapSpec; label: string }) {
  const { lang } = useI18n();
  const all = spec.values.flatMap((row) => row.filter((v): v is number => v !== null));
  const { min, max } = range(all);
  const every = Math.max(1, Math.ceil(spec.columns.length / 8));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        role="img"
        aria-label={label}
        className="grid min-w-0 gap-0.5 text-xs text-muted-foreground"
        style={{
          gridTemplateColumns: `minmax(0, max-content) repeat(${spec.columns.length}, minmax(0, 1fr))`,
        }}
      >
        <span />
        {spec.columns.map((column, index) => (
          <span key={`c-${column}-${index}`} className="truncate text-center tabular-nums">
            {index % every === 0 ? column : ""}
          </span>
        ))}
        {spec.rows.map((row, r) => [
          <span key={`r-${row}-${r}`} className="truncate pr-1.5">
            {row}
          </span>,
          ...spec.columns.map((column, c) => {
            const value = spec.values[r]?.[c] ?? null;
            return (
              <span
                key={`v-${row}-${column}-${r}-${c}`}
                data-slot="heat-cell"
                title={`${row} · ${column}: ${value === null ? "–" : formatVizValue(value, lang, spec)}`}
                className="h-4 min-w-0 rounded-[3px] bg-muted"
                style={{ background: cellColor(seqStep(value, min, max)) }}
              />
            );
          }),
        ])}
      </div>
      <Scale min={min} max={max} spec={spec} />
    </div>
  );
}

function CalendarGrid({ spec, label }: { spec: VizCalendarSpec; label: string }) {
  const { lang } = useI18n();
  const cells = calendarCells(spec.days);
  const weeks = Math.max(1, ...cells.map((cell) => cell.week + 1));
  const { min, max } = range(spec.days.map((day) => day.value));
  const weekday = new Intl.DateTimeFormat(vizLocale(lang), { weekday: "short", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(vizLocale(lang), { month: "short", timeZone: "UTC" });
  const monthStarts = cells.filter((cell) => cell.weekday === 0 && Number(cell.date.slice(8)) <= 7);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        role="img"
        aria-label={label}
        className="grid min-w-0 gap-0.5 text-xs text-muted-foreground"
        style={{
          gridTemplateColumns: `minmax(0, max-content) repeat(${weeks}, minmax(0, 1fr))`,
          gridTemplateRows: `auto repeat(7, minmax(0, auto))`,
        }}
      >
        {monthStarts.map((cell) => (
          <span
            key={`m-${cell.date}`}
            className="truncate"
            style={{ gridColumn: `${cell.week + 2} / span 4`, gridRow: 1 }}
          >
            {month.format(new Date(`${cell.date}T00:00:00Z`))}
          </span>
        ))}
        {[0, 2, 4].map((day) => (
          <span key={`d-${day}`} className="pr-1.5" style={{ gridColumn: 1, gridRow: day + 2 }}>
            {weekday.format(new Date(Date.UTC(2024, 0, 1 + day)))}
          </span>
        ))}
        {cells.map((cell) => (
          <span
            key={cell.date}
            data-slot="heat-cell"
            title={`${formatVizDate(cell.date, lang, true)}: ${cell.value === null ? "–" : formatVizValue(cell.value, lang, spec)}`}
            className={cn(
              "aspect-square max-h-4 min-w-0 rounded-[3px]",
              cell.value === null ? "bg-muted/50" : "bg-muted",
            )}
            style={{
              gridColumn: cell.week + 2,
              gridRow: cell.weekday + 2,
              background: cellColor(seqStep(cell.value, min, max)),
            }}
          />
        ))}
      </div>
      <Scale min={min} max={max} spec={spec} />
    </div>
  );
}

export function HeatGrid({
  spec,
  label,
}: {
  spec: VizHeatmapSpec | VizCalendarSpec;
  label: string;
}) {
  return (
    <div data-slot="heat-grid" className="min-w-0">
      {spec.type === "heatmap" ? (
        <MatrixGrid spec={spec} label={label} />
      ) : (
        <CalendarGrid spec={spec} label={label} />
      )}
    </div>
  );
}
