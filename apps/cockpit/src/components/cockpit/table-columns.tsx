import { Badge } from "@ui/atoms/badge";
import type { DataTableColumn } from "@ui/lib/table";
import type { ReactNode } from "react";
import { pluralKey } from "@/lib/i18n";
import type { useI18n } from "@/lib/i18n-context";
import { statusLabel } from "@/lib/status-label";

export const MISSING = "—";

export function stringValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return MISSING;
  if (Array.isArray(value)) return value.length === 0 ? MISSING : String(value.length);
  return String(value);
}

export interface Relation {
  href: string | null;
  label: string;
}

interface ColumnOptions {
  width?: string;
  align?: "start" | "end";
  ownsRowLink?: boolean;
  interactive?: boolean;
  cardLabel?: boolean;
  priority?: "high" | "low";
}

export function tableColumns<TRow>({
  t,
  dateTime,
}: {
  t: ReturnType<typeof useI18n>["t"];
  dateTime: ReturnType<typeof useI18n>["dateTime"];
}) {
  const base = (id: string, label: string, options?: ColumnOptions) => ({
    id,
    header: label,
    width: options?.width,
    align: options?.align,
    ownsRowLink: options?.ownsRowLink,
    interactive: options?.interactive,
    cardLabel: options?.cardLabel,
    priority: options?.priority,
  });

  return {
    text(
      id: string,
      get: (row: TRow) => unknown,
      label: string,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return { ...base(id, label, options), cell: (row) => stringValue(get(row)) };
    },

    status(
      id: string,
      get: (row: TRow) => unknown,
      label: string,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return {
        ...base(id, label, options),
        cell: (row) => {
          const value = get(row);
          if (value === null || value === undefined || value === "") return MISSING;
          const label = statusLabel(t, String(value));
          return (
            <Badge
              variant="outline"
              className="h-auto max-h-10 overflow-hidden whitespace-normal text-left"
              title={label}
            >
              {label}
            </Badge>
          );
        },
      };
    },

    date(
      id: string,
      get: (row: TRow) => unknown,
      label: string,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return {
        ...base(id, label, { cardLabel: true, ...options }),
        cell: (row) => {
          const value = get(row);
          return typeof value === "string" && value ? dateTime(value) : MISSING;
        },
      };
    },

    link(
      id: string,
      get: (row: TRow) => Relation | null,
      label: string,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return {
        ...base(id, label, { ...options, interactive: true }),
        cell: (row, index) => {
          const relation = get(row);
          if (!relation?.label) return MISSING;
          if (!relation.href) return relation.label;
          return (
            <a
              className="font-medium underline-offset-4 hover:underline"
              href={relation.href}
              data-testid={`${id}-link-${index}`}
              onClick={(event) => event.stopPropagation()}
            >
              {relation.label}
            </a>
          );
        },
      };
    },

    chips(
      id: string,
      get: (row: TRow) => Relation[],
      label: string,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return {
        ...base(id, label, { ...options, interactive: true }),
        cell: (row, rowIndex) => {
          const relations = get(row);
          if (relations.length === 0) return MISSING;
          const visible = relations.slice(0, 1);
          const hidden = relations.length - visible.length;
          return (
            <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
              {visible.map((relation, index) =>
                relation.href ? (
                  <a
                    key={relation.label}
                    className="block min-w-0 truncate rounded-md border px-1.5 py-0.5 text-xs underline-offset-4 hover:underline"
                    href={relation.href}
                    title={relation.label}
                    data-testid={`${id}-chip-${rowIndex}-${index}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {relation.label}
                  </a>
                ) : (
                  <span
                    key={relation.label}
                    className="block min-w-0 truncate rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground"
                    title={relation.label}
                  >
                    {relation.label}
                  </span>
                ),
              )}
              {hidden > 0 ? (
                <span
                  className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground"
                  title={t(pluralKey("common.moreRelations", hidden), { count: hidden })}
                >
                  <span aria-hidden="true">+{hidden}</span>
                  <span className="sr-only">
                    {t(pluralKey("common.moreRelations", hidden), { count: hidden })}
                  </span>
                </span>
              ) : null}
            </span>
          );
        },
      };
    },

    custom(
      id: string,
      label: string,
      render: (row: TRow, index: number) => ReactNode,
      options?: ColumnOptions,
    ): DataTableColumn<TRow> {
      return { ...base(id, label, options), cell: render };
    },
  };
}
