import { PAGE_GUTTER } from "@ui/lib/page-frame";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Search } from "lucide-react";
import type { ReactNode } from "react";

export interface AppShellNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number | undefined;
  quiet?: boolean | undefined;
  shortcut?: string | undefined;
  keys?: string | undefined;
  testId?: string | undefined;
}

export function AppRail({
  top,
  bottom,
  items,
  active,
  onNavigate,
}: {
  top?: ReactNode;
  bottom?: ReactNode;
  items: readonly AppShellNavItem[];
  active: string | null;
  onNavigate(id: string): void;
}) {
  const { t } = useI18n();
  const loud = items.filter((item) => !item.quiet);
  const quiet = items.filter((item) => item.quiet);
  const button = (item: AppShellNavItem) => (
    <li key={item.id}>
      <button
        type="button"
        aria-current={item.id === active ? "page" : undefined}
        aria-keyshortcuts={item.keys}
        title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
        data-testid={item.testId}
        onClick={() => onNavigate(item.id)}
        className={cn(
          "relative flex w-16 flex-col items-center justify-center gap-1 rounded-panel px-0.5 text-[0.6875rem] leading-tight font-medium",
          item.quiet ? "min-h-12" : "min-h-14",
          item.id === active
            ? "bg-role-compute text-role-compute-ink"
            : item.quiet
              ? "text-muted-foreground hover:bg-secondary hover:text-foreground"
              : "text-foreground/80 hover:bg-secondary hover:text-foreground",
        )}
      >
        <span aria-hidden className={item.quiet ? "[&_svg]:size-5" : "[&_svg]:size-5.5"}>
          {item.icon}
        </span>
        <span className="max-w-full truncate">{item.label}</span>
        {item.badge ? (
          <span
            data-testid={item.testId ? `${item.testId}-count` : undefined}
            className="absolute top-1 right-2 min-w-4.5 rounded-full bg-primary px-1 text-center text-xs leading-4.5 font-semibold text-primary-foreground tabular-nums"
          >
            {item.badge}
          </span>
        ) : null}
      </button>
    </li>
  );
  return (
    <nav
      aria-label={t.shell.nav}
      data-slot="app-rail"
      className="flex h-full w-18 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r bg-background py-4"
    >
      {top ? <div className="mb-3 flex flex-col items-center">{top}</div> : null}
      <ul className="flex flex-col gap-1.5">{loud.map(button)}</ul>
      {quiet.length ? (
        <>
          <span aria-hidden className="my-2 h-px w-8 bg-border" />
          <ul className="flex flex-col gap-1.5">{quiet.map(button)}</ul>
        </>
      ) : null}
      {bottom}
    </nav>
  );
}

export function AppShell({
  rail,
  context,
  onSearch,
  actions,
  settings,
  account,
  banner,
  dock,
  children,
}: {
  rail: ReactNode;
  context?: ReactNode;
  onSearch(): void;
  actions?: ReactNode;
  settings?: ReactNode;
  account?: ReactNode;
  banner?: ReactNode;
  dock?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div
      data-slot="app-shell"
      className="grid h-dvh min-h-0 grid-cols-[auto_1fr] overflow-clip bg-background text-foreground"
    >
      {rail}
      <div className="flex min-h-0 min-w-0 flex-col">
        <header
          data-slot="app-shell-header"
          className="flex h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-3 sm:px-5"
        >
          <div className="flex min-w-0 flex-1 basis-0 items-center gap-3 truncate text-sm text-muted-foreground">
            {context}
          </div>
          <button
            type="button"
            onClick={onSearch}
            aria-keyshortcuts="Meta+K Control+K"
            data-testid="shell-search"
            className="inline-flex h-10 min-w-0 shrink items-center gap-2.5 rounded-control border bg-secondary/40 px-3 text-sm text-muted-foreground hover:bg-secondary sm:w-85"
          >
            <Search aria-hidden className="size-4 shrink-0" />
            <span className="sr-only">{t.shell.searchLabel}</span>
            <span aria-hidden className="hidden truncate sm:inline">
              {t.shell.search}
            </span>
            <kbd
              aria-hidden
              className="ml-auto hidden rounded border bg-background px-1.5 font-mono text-xs sm:inline"
            >
              {t.shell.shortcut}
            </kbd>
          </button>
          <div className="flex flex-1 basis-0 items-center justify-end gap-1.5">
            {actions}
            {settings}
            {account}
          </div>
        </header>
        {banner}
        <main
          data-slot="app-shell-main"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip"
        >
          {children}
        </main>
        {dock ? (
          <section
            aria-label={t.shell.dock}
            data-slot="app-shell-dock"
            className={cn("shrink-0 border-t bg-background/90 py-3", PAGE_GUTTER)}
          >
            {dock}
          </section>
        ) : null}
      </div>
    </div>
  );
}
