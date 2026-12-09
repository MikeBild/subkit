import { VIZ_OTHER } from "@ui/lib/viz";
import type { OriginRow, UsageOrigin } from "@/features/usage/model/usage-model";
import { useI18n } from "@/lib/i18n-context";
import { LEGEND_ORDER, ORIGIN_HELP, ORIGIN_LABEL, ShareBar, type UsageFormat } from "./format";

export function OriginLegend({
  rows,
  colors,
  measure,
  format,
  onOpen,
}: {
  rows: readonly OriginRow[];
  colors: ReadonlyMap<UsageOrigin, string>;
  measure: "cost" | "tokens";
  format: UsageFormat;
  onOpen(origin: UsageOrigin): void;
}) {
  const { t } = useI18n();
  const byOrigin = new Map(rows.map((row) => [row.key, row]));
  const shown = LEGEND_ORDER.filter((origin) => byOrigin.has(origin));
  return (
    <ul className="mt-3 divide-y border-t" data-testid="usage-origins">
      {shown.map((origin) => {
        const row = byOrigin.get(origin);
        if (!row) return null;
        const name = t(ORIGIN_LABEL[origin]);
        const color = colors.get(origin) ?? VIZ_OTHER;
        return (
          <li key={origin}>
            <button
              type="button"
              onClick={() => onOpen(origin)}
              title={t(ORIGIN_HELP[origin])}
              data-testid="usage-origin"
              data-origin={origin}
              className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[auto_minmax(140px,220px)_1fr_auto_auto]"
            >
              <span
                aria-hidden="true"
                className="size-3 rounded-[3px]"
                style={{ background: color }}
              />
              <span className="text-sm font-medium">{name}</span>
              <span className="col-span-3 col-start-2 sm:col-span-1 sm:col-start-auto">
                <ShareBar share={row.share} color={color} />
              </span>
              <span className="col-start-3 row-start-1 text-right text-sm tabular-nums sm:col-start-auto sm:row-start-auto sm:w-24">
                {measure === "tokens" ? (
                  format.count(row.tokens)
                ) : row.cost === null ? (
                  <span className="text-muted-foreground">{t("usage.unpriced")}</span>
                ) : (
                  format.money(row.cost)
                )}
              </span>
              <span className="hidden w-12 text-right text-xs text-muted-foreground tabular-nums sm:block">
                {format.percent(row.share)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
