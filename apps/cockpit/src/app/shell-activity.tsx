import { cn } from "@ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/molecules/popover";
import { StatusIcon, StatusRail } from "@/components/cockpit/patterns";
import { pluralKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { absolute } from "./links";
import {
  SHELL_ACTIVITY_LIMIT,
  type ShellActivityItem,
  type ShellActivityView,
} from "./shell-activity-model";
import { useShellActivity } from "./use-shell-activity";

export function shellActivityLabel(
  t: ReturnType<typeof useI18n>["t"],
  view: Pick<ShellActivityView, "running" | "waiting">,
): string {
  return [
    view.running > 0
      ? t(pluralKey("shellActivity.running", view.running), { count: view.running })
      : null,
    view.waiting > 0
      ? t(pluralKey("shellActivity.waiting", view.waiting), { count: view.waiting })
      : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function ShellActivityTrigger({ view }: { view: ShellActivityView }) {
  return (
    <span className="flex items-center gap-3 text-xs font-medium tabular-nums">
      {view.running > 0 ? (
        <span className="flex items-center gap-1" data-testid="shell-activity-running">
          <StatusIcon state="running" />
          {view.running}
        </span>
      ) : null}
      {view.waiting > 0 ? (
        <span className="flex items-center gap-1" data-testid="shell-activity-waiting">
          <StatusIcon state="you" />
          {view.waiting}
        </span>
      ) : null}
    </span>
  );
}

function ItemRow({ item }: { item: ShellActivityItem }) {
  const { t } = useI18n();
  const name = item.name ?? t("shellActivity.unnamed");
  return (
    <li>
      <a
        href={absolute(item.href)}
        aria-label={t("shellActivity.open", { name })}
        className="flex min-h-11 min-w-0 flex-col justify-center gap-0.5 rounded-md px-2 py-1 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
        data-testid={`shell-activity-item-${item.kind}-${item.id}`}
      >
        <span className="min-w-0 truncate text-sm">
          <span className="text-muted-foreground">{t(`shellActivity.kind.${item.kind}`)}</span>{" "}
          {t("shellActivity.quoted", { name })}
        </span>
        <StatusRail state={item.state} size="xs" live={false} />
      </a>
    </li>
  );
}

export function ShellActivityList({ view }: { view: ShellActivityView }) {
  const { t } = useI18n();
  const listedYou = view.items.filter((item) => item.state === "you").length;
  return (
    <div className="grid gap-2" data-testid="shell-activity-list">
      <h2 className="text-sm font-semibold">{t("shellActivity.title")}</h2>
      {view.items.length > 0 ? (
        <ul className="grid gap-1">
          {view.items.slice(0, SHELL_ACTIVITY_LIMIT).map((item) => (
            <ItemRow key={`${item.kind}-${item.id}`} item={item} />
          ))}
        </ul>
      ) : null}
      {view.waiting > listedYou ? (
        <p className="text-xs text-muted-foreground">
          {t("shellActivity.attentionOnly")}{" "}
          <a
            href={absolute("/intake")}
            className="underline underline-offset-4"
            data-testid="shell-activity-overview"
          >
            {t("shellActivity.overview")}
          </a>
        </p>
      ) : null}
    </div>
  );
}

export function ShellActivity({ className }: { className?: string }) {
  const { t } = useI18n();
  const view = useShellActivity();
  if (view.hidden) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-10 shrink-0 items-center rounded-control px-2 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring",
            "aria-expanded:bg-secondary",
            className,
          )}
          data-testid="shell-activity-trigger"
        >
          <span aria-hidden>
            <ShellActivityTrigger view={view} />
          </span>
          <span className="sr-only">{shellActivityLabel(t, view)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3" data-testid="shell-activity-popover">
        <ShellActivityList view={view} />
      </PopoverContent>
    </Popover>
  );
}
