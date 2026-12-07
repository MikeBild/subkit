import { type AuditKind, auditKindOf } from "@shared/audit-kind.ts";

export type AuditKindFacet = Readonly<Record<"all" | AuditKind, number>>;

export interface AuditActionCount {
  readonly action: string;
  readonly result: string;
  readonly count: number;
}

export function auditKindFacet(rows: readonly AuditActionCount[]): AuditKindFacet {
  const facet: Record<"all" | AuditKind, number> = {
    all: 0,
    approval: 0,
    run: 0,
    change: 0,
    created: 0,
    error: 0,
    access: 0,
  };
  for (const row of rows) {
    facet[auditKindOf(row.action, row.result)] += row.count;
    facet.all += row.count;
  }
  return facet;
}
