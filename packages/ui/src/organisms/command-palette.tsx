import { ENTITY_ICON, type EntityKind } from "@ui/lib/flow-vocabulary";
import { matches } from "@ui/lib/search";
import { useI18n } from "@ui/lib/ui-context";
import type { LucideIcon } from "lucide-react";
import { LifeBuoy, MessageSquare } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./command";

export interface PaletteItem {
  id: string;
  label: string;
  sub?: string | undefined;
  kind?: EntityKind | undefined;
  icon?: LucideIcon | undefined;
  onSelect(): void;
}

export interface PaletteGroup {
  id: string;
  label: string;
  items: readonly PaletteItem[];
}

export function paletteGroups(
  query: string,
  groups: readonly PaletteGroup[],
  recent: readonly PaletteGroup[],
  limit = 5,
): PaletteGroup[] {
  const q = query.trim();
  const source = q ? groups : recent;
  return source
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => matches(q, item.label, item.sub ?? ""))
        .slice(0, q ? limit : 8),
    }))
    .filter((group) => group.items.length > 0);
}

function Item({ item }: { item: PaletteItem }) {
  const Icon = item.icon ?? (item.kind ? ENTITY_ICON[item.kind] : undefined);
  return (
    <CommandItem value={item.id} onSelect={item.onSelect}>
      {Icon ? <Icon aria-hidden /> : null}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.sub ? (
        <span className="shrink-0 text-xs text-muted-foreground group-data-selected/command-item:text-foreground">
          {item.sub}
        </span>
      ) : null}
    </CommandItem>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  groups,
  recent = [],
  onAsk,
  onReport,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  query: string;
  onQueryChange(query: string): void;
  groups: readonly PaletteGroup[];
  recent?: readonly PaletteGroup[];
  onAsk?: ((query: string) => void) | undefined;
  onReport?: ((query: string) => void) | undefined;
}) {
  const { t } = useI18n();
  const p = t.palette;
  const q = query.trim();
  const shown = paletteGroups(query, groups, recent);
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={p.title}
      description={p.placeholder}
    >
      <Command shouldFilter={false} loop>
        <CommandInput
          value={query}
          onValueChange={onQueryChange}
          placeholder={p.placeholder}
          aria-label={p.title}
        />
        <CommandList className="max-h-96">
          <CommandEmpty>{p.empty}</CommandEmpty>
          {q && (onAsk || onReport) ? (
            <CommandGroup heading={p.askGroup}>
              {onAsk ? (
                <CommandItem value="__ask__" onSelect={() => onAsk(q)}>
                  <MessageSquare aria-hidden className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{p.ask(q)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground group-data-selected/command-item:text-foreground">
                    {p.askHint}
                  </span>
                </CommandItem>
              ) : null}
              {onReport ? (
                <CommandItem value="__report__" onSelect={() => onReport(q)}>
                  <LifeBuoy aria-hidden className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{t.report.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground group-data-selected/command-item:text-foreground">
                    {p.reportHint}
                  </span>
                </CommandItem>
              ) : null}
            </CommandGroup>
          ) : null}
          {shown.map((group) => (
            <CommandGroup key={group.id} heading={group.label}>
              {group.items.map((item) => (
                <Item key={item.id} item={item} />
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
