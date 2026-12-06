import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  formatVizValue,
  VIZ_SEQ,
  VIZ_SEQ_STEPS,
  type VizFunnelSpec,
  vizFormatter,
} from "@ui/lib/viz";

export function funnelShares(values: readonly number[]) {
  const first = values[0] ?? 0;
  return values.map((value, index) => {
    const previous = index === 0 ? null : (values[index - 1] ?? 0);
    return {
      width: first > 0 ? Math.min(1, Math.max(0, value / first)) : 0,
      conversion: previous === null || previous <= 0 ? null : (value / previous) * 100,
    };
  });
}

export function FunnelBars({
  spec,
  className,
}: {
  spec: VizFunnelSpec;
  className?: string | undefined;
}) {
  const { t, lang } = useI18n();
  const shares = funnelShares(spec.stages.map((stage) => stage.value));
  const fmt = vizFormatter(
    spec.stages.map((stage) => stage.value),
    lang,
    spec,
  );
  return (
    <ol data-slot="funnel" className={cn("flex min-w-0 flex-col gap-2.5", className)}>
      {spec.stages.map((stage, index) => {
        const share = shares[index];
        const color = VIZ_SEQ[Math.max(0, VIZ_SEQ_STEPS - 1 - index)];
        return (
          <li key={`${stage.label}-${index}`} className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-xs">
              <span className="min-w-0 truncate font-medium">{stage.label}</span>
              <span className="flex shrink-0 gap-2 tabular-nums">
                <span className="font-medium">{fmt(stage.value)}</span>
                {share?.conversion != null ? (
                  <span className="text-muted-foreground">
                    {t.viz.conversion(
                      formatVizValue(share.conversion, lang, {
                        format: { style: "percent", digits: 0 },
                      }),
                    )}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="h-3 w-full">
              <div
                aria-hidden
                className="h-full min-w-1 rounded-r-[4px]"
                style={{ width: `${(share?.width ?? 0) * 100}%`, background: color }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
