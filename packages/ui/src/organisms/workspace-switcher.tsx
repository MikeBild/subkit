import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@ui/molecules/dropdown-menu";
import { Loader2, Plus } from "lucide-react";
import type { ReactNode } from "react";

export interface WorkspaceOption {
  id: string;
  name: string;
  meta?: string | undefined;
  color?: string | undefined;
  own?: boolean | undefined;
}

export interface WorkspaceAction {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "default" | "destructive";
  testId?: string | undefined;
  onSelect(): void;
}

function Tile({ workspace, size = "md" }: { workspace: WorkspaceOption; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-primary-foreground",
        size === "md" ? "size-9 text-sm" : "size-6 text-xs",
        workspace.color ?? "bg-primary",
      )}
    >
      {workspace.name.charAt(0).toLocaleUpperCase()}
    </span>
  );
}

export function WorkspaceSwitcher({
  workspaces,
  current,
  onSelect,
  onCreate,
  actions = [],
  open,
  onOpenChange,
  pending,
  loading = false,
  failed = false,
  note,
  compact = true,
  modal = true,
}: {
  workspaces: readonly WorkspaceOption[];
  current: string;
  onSelect(id: string): void;
  onCreate?: (() => void) | undefined;
  actions?: readonly WorkspaceAction[];
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  pending?: string | undefined;
  loading?: boolean;
  failed?: boolean;
  note?: string | undefined;
  compact?: boolean;
  modal?: boolean;
}) {
  const { t } = useI18n();
  const w = t.workspace;
  const active = workspaces.find((workspace) => workspace.id === current) ?? workspaces[0];
  if (!active) return null;
  const short = active.name.split(/\s+/)[0] ?? active.name;
  return (
    <DropdownMenu
      modal={modal}
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <DropdownMenuTrigger
        aria-busy={pending ? true : undefined}
        title={active.name}
        data-testid="workspace-switcher"
        className={cn(
          "inline-flex min-w-0 items-center gap-1 rounded-panel p-0.5 hover:bg-secondary",
          compact ? "flex-col" : "gap-2",
        )}
      >
        <span className="sr-only">{w.label(active.name)}</span>
        <span aria-hidden className="contents">
          <Tile workspace={active} />
        </span>
        <span
          aria-hidden
          className={cn(
            "max-w-16 truncate font-semibold",
            compact ? "text-xs text-muted-foreground" : "text-sm",
          )}
        >
          {compact ? `${short} ▾` : active.name}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" sideOffset={6} className="w-78">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{w.heading}</DropdownMenuLabel>
        {loading ? (
          <DropdownMenuLabel className="flex items-center gap-2 py-2 font-normal text-muted-foreground">
            <Loader2 aria-hidden className="size-4 animate-spin" />
            {w.loading}
          </DropdownMenuLabel>
        ) : null}
        <DropdownMenuRadioGroup value={active.id} onValueChange={onSelect}>
          {workspaces.map((workspace) => (
            <DropdownMenuRadioItem
              key={workspace.id}
              value={workspace.id}
              disabled={Boolean(pending)}
              data-testid="workspace-switch-option"
              className="gap-2.5 py-2"
            >
              <Tile workspace={workspace} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5 truncate font-semibold">
                  {workspace.name}
                  {workspace.own ? (
                    <span className="rounded-full bg-secondary px-1.5 text-xs font-semibold text-muted-foreground">
                      {w.own}
                    </span>
                  ) : null}
                </span>
                {workspace.meta ? (
                  <span className="truncate text-xs text-muted-foreground">{workspace.meta}</span>
                ) : null}
              </span>
              {pending === workspace.id ? (
                <Loader2 aria-hidden className="size-4 animate-spin text-muted-foreground" />
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {note ? (
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {note}
          </DropdownMenuLabel>
        ) : null}
        {onCreate || actions.length > 0 ? <DropdownMenuSeparator /> : null}
        {onCreate ? (
          <DropdownMenuItem onSelect={onCreate}>
            <Plus aria-hidden />
            {w.create}
          </DropdownMenuItem>
        ) : null}
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.id}
            data-testid={action.testId}
            variant={action.tone === "destructive" ? "destructive" : "default"}
            onSelect={action.onSelect}
          >
            {action.icon}
            {action.label}
          </DropdownMenuItem>
        ))}
        {failed ? (
          <DropdownMenuLabel className="text-xs font-normal text-destructive-ink">
            {w.failed}
          </DropdownMenuLabel>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
