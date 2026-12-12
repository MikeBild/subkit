import { Pill, type Tone } from "@ui/atoms/pill";
import { RunBars } from "@ui/atoms/run-bars";
import type { EntityKind, EntityRule } from "@ui/lib/flow-vocabulary";
import { DEFAULT_ENTITY_RULES } from "@ui/lib/flow-vocabulary";
import type { RunOutcome } from "@ui/lib/run-history";
import { cn } from "@ui/lib/utils";
import { MiniBars } from "@ui/molecules/charts";
import { EntityCell } from "@ui/molecules/entity-cell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@ui/molecules/table";
import type { ReactNode } from "react";

export interface SettingsTableRow {
  id: string;
  name: string;
  kind?: EntityKind | undefined;
  cells: readonly ReactNode[];
  state?: { label: string; tone: Tone } | undefined;
  usage?: readonly RunOutcome[] | undefined;
  action?: ReactNode;
}

export interface SettingsTable {
  label: string;
  columns: readonly string[];
  stateColumn?: string | undefined;
  usageColumn?: string | undefined;
  rows: readonly SettingsTableRow[];
  fallback?: EntityKind | undefined;
}

export function SettingsSection({
  id,
  title,
  description,
  children,
  table,
  chart,
  actions,
  rules = DEFAULT_ENTITY_RULES,
  className,
}: {
  id?: string | undefined;
  title: string;
  description?: string | undefined;
  children?: ReactNode;
  table?: SettingsTable | undefined;
  chart?: { label: string; values: readonly number[] } | undefined;
  actions?: ReactNode;
  rules?: readonly EntityRule[];
  className?: string | undefined;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      aria-label={headingId ? undefined : title}
      data-slot="settings-section"
      className={cn("flex flex-col gap-3 rounded-panel border bg-card p-4", className)}
    >
      <header className="flex flex-col gap-1">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </header>
      {children ? <div className="flex flex-col divide-y">{children}</div> : null}
      {chart ? <MiniBars data={[...chart.values]} label={chart.label} className="h-24" /> : null}
      {table ? (
        <div className="-mx-4 overflow-x-auto">
          <Table aria-label={table.label} className="table-auto">
            <TableHeader>
              <TableRow>
                {table.columns.map((column) => (
                  <TableHead key={column} className="px-4 whitespace-nowrap">
                    {column}
                  </TableHead>
                ))}
                {table.stateColumn ? (
                  <TableHead className="px-4">{table.stateColumn}</TableHead>
                ) : null}
                {table.usageColumn ? (
                  <TableHead className="px-4">{table.usageColumn}</TableHead>
                ) : null}
                {table.rows.some((row) => row.action) ? <TableHead className="px-4" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="px-4">
                    <EntityCell
                      name={row.name}
                      kind={row.kind}
                      fallback={table.fallback ?? "plug"}
                      rules={rules}
                      size="sm"
                    />
                  </TableCell>
                  {row.cells.map((cell, index) => (
                    <TableCell key={index} className="px-4 whitespace-nowrap text-muted-foreground">
                      {cell}
                    </TableCell>
                  ))}
                  {table.stateColumn ? (
                    <TableCell className="px-4">
                      {row.state ? <Pill tone={row.state.tone}>{row.state.label}</Pill> : null}
                    </TableCell>
                  ) : null}
                  {table.usageColumn ? (
                    <TableCell className="px-4">
                      {row.usage ? <RunBars history={row.usage} /> : null}
                    </TableCell>
                  ) : null}
                  {table.rows.some((entry) => entry.action) ? (
                    <TableCell className="px-4 text-right">{row.action}</TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </section>
  );
}
