import { IconTile } from "@ui/atoms/icon-tile";
import { Panel } from "@ui/atoms/pill";
import { ShieldCheck } from "lucide-react";
import { type ReactNode, useId } from "react";
import { useI18n } from "@/lib/i18n-context";

export function RunWhy({
  rows,
  boundary,
  testId,
}: {
  rows: { label: string; value: ReactNode; mono?: boolean }[];
  boundary?: ReactNode;
  testId?: string;
}) {
  const { t } = useI18n();
  const heading = useId();
  return (
    <section aria-labelledby={heading} data-testid={testId}>
      <Panel>
        <div className="mb-3 flex items-center gap-3">
          <IconTile icon={ShieldCheck} size="sm" />
          <p id={heading} className="font-semibold">
            {t("runs.caller.why")}
          </p>
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <span className="text-muted-foreground">{row.label}</span>
              <span className={row.mono ? "break-all font-mono text-xs" : "min-w-0"}>
                {row.value}
              </span>
            </div>
          ))}
        </div>
        {boundary ? <p className="mt-3 rounded-lg bg-secondary p-3 text-sm">{boundary}</p> : null}
      </Panel>
    </section>
  );
}
