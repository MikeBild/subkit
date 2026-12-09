import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui/molecules/select";
import type { MouseEvent, ReactNode } from "react";

export interface SettingsNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  href?: string | undefined;
  mark?: ReactNode;
}

export interface SettingsNavGroup {
  id: string;
  label?: string | undefined;
  items: readonly SettingsNavItem[];
}

function plainClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

const ITEM =
  "flex h-9 w-full items-center gap-2 rounded-control px-2 text-left text-sm [&_svg]:size-4 [&_svg]:shrink-0";

export function SettingsLayout({
  groups,
  active,
  onSelect,
  title,
  description,
  footer,
  navLabel,
  testId = "settings-nav",
  selectTestId,
  fill = false,
  children,
}: {
  groups: readonly SettingsNavGroup[];
  active: string;
  onSelect(id: string): void;
  title?: string | undefined;
  description?: string | undefined;
  footer?: ReactNode;
  navLabel?: string | undefined;
  testId?: string | undefined;
  selectTestId?: string | undefined;
  fill?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const label = navLabel ?? t.shell.settings;
  const items = groups.flatMap((group) => group.items);
  const select = selectTestId ?? `${testId}-select`;
  return (
    <div
      data-slot="settings-layout"
      data-fill={fill ? "true" : undefined}
      className={cn(
        "grid min-h-0 md:grid-cols-[15rem_minmax(0,1fr)]",
        fill
          ? "flex-1 grid-rows-[auto_minmax(0,1fr)] gap-0 md:grid-rows-1"
          : "gap-4 py-4 md:gap-6 md:py-6",
      )}
    >
      <div className={cn("md:hidden", fill && "px-4 pt-4")} data-testid={`${testId}-compact`}>
        <Select value={active} onValueChange={onSelect}>
          <SelectTrigger aria-label={label} className="w-full" data-testid={`${select}-trigger`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {groups.map((group) =>
              group.items.map((item) => (
                <SelectItem key={item.id} value={item.id} data-testid={`${select}-${item.id}`}>
                  <span className="flex min-w-0 items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0">
                    <span aria-hidden className="inline-flex">
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                    {item.mark}
                  </span>
                </SelectItem>
              )),
            )}
          </SelectContent>
        </Select>
      </div>
      <nav
        aria-label={label}
        className={cn(
          "hidden flex-col gap-4 md:flex",
          fill && "min-h-0 overflow-y-auto border-r px-3 py-6",
        )}
        data-testid={testId}
        data-items={items.length}
      >
        {groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            {group.label ? (
              <h2 className="px-2 pb-1 text-xs font-semibold text-muted-foreground">
                {group.label}
              </h2>
            ) : null}
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const current = item.id === active;
                const look = cn(
                  ITEM,
                  current
                    ? "bg-secondary font-semibold text-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                );
                const body = (
                  <>
                    <span aria-hidden className="inline-flex">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.mark}
                  </>
                );
                return (
                  <li key={item.id}>
                    {item.href ? (
                      <a
                        href={item.href}
                        aria-current={current ? "page" : undefined}
                        className={look}
                        data-testid={`${testId}-${item.id}`}
                        onClick={(event) => {
                          if (!plainClick(event)) return;
                          event.preventDefault();
                          onSelect(item.id);
                        }}
                      >
                        {body}
                      </a>
                    ) : (
                      <button
                        type="button"
                        aria-current={current ? "page" : undefined}
                        onClick={() => onSelect(item.id)}
                        className={look}
                        data-testid={`${testId}-${item.id}`}
                      >
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {footer ? <div className="border-t px-2 pt-4">{footer}</div> : null}
      </nav>
      <div className={cn("flex min-w-0 flex-col", fill ? "min-h-0" : "gap-4")}>
        {title ? (
          <header className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold leading-8 tracking-tight">{title}</h1>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </header>
        ) : null}
        {children}
        {footer ? (
          <div className={cn("border-t pt-4 md:hidden", fill && "px-4 pb-2")}>{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
