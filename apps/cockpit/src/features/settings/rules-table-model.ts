export type RuleLevel = "workspace" | "driver" | "connector" | "action";
export type RuleMode = "ask" | "allow";

export interface RowTarget {
  class?: "egress" | undefined;
  area: string;
  connector_id: string | null;
  operation: string | null;
}

export interface TableRule extends RowTarget {
  mode: RuleMode;
}

export interface TableConnector {
  id: string;
  name: string;
  area: string;
  environment: string;
  operations: readonly string[];
}

export interface TableView {
  areas: readonly string[];
  catalog: readonly TableConnector[];
}

export interface TableRow {
  level: RuleLevel;
  target: RowTarget;
  connector: TableConnector | null;
  match: boolean;
}

export type RowState =
  | { kind: "set"; mode: RuleMode }
  | { kind: "inherited"; mode: RuleMode; from: Exclude<RuleLevel, "action"> }
  | { kind: "default"; mode: RuleMode | null };

const sameTarget = (a: RowTarget, b: RowTarget) =>
  (a.class ?? null) === (b.class ?? null) &&
  a.area === b.area &&
  a.connector_id === b.connector_id &&
  a.operation === b.operation;

export function ruleLevel(target: RowTarget): RuleLevel {
  if (target.area === "workspace") return "workspace";
  if (target.operation) return "action";
  return target.connector_id ? "connector" : "driver";
}

export function rowState(rules: readonly TableRule[], target: RowTarget): RowState {
  const own = rules.find((rule) => sameTarget(rule, target));
  if (own) return { kind: "set", mode: own.mode };
  const parents: { level: Exclude<RuleLevel, "action">; target: RowTarget }[] = [
    ...(target.operation
      ? [{ level: "connector" as const, target: { ...target, operation: null } }]
      : []),
    ...(target.connector_id
      ? [{ level: "driver" as const, target: { ...target, connector_id: null, operation: null } }]
      : []),
    ...(target.area !== "workspace"
      ? [
          {
            level: "workspace" as const,
            target: { class: target.class, area: "workspace", connector_id: null, operation: null },
          },
        ]
      : []),
  ];
  for (const parent of parents) {
    const rule = rules.find((candidate) => sameTarget(candidate, parent.target));
    if (rule) return { kind: "inherited", mode: rule.mode, from: parent.level };
  }
  return { kind: "default", mode: target.class === "egress" ? "ask" : null };
}

export function rulesTableRows(
  view: TableView,
  extraOperations: Readonly<Record<string, readonly string[]>>,
  search: string,
): TableRow[] {
  const term = search.trim().toLowerCase();
  const rows: TableRow[] = term
    ? []
    : [
        {
          level: "workspace",
          target: { area: "workspace", connector_id: null, operation: null },
          connector: null,
          match: false,
        },
      ];
  for (const area of view.areas) {
    const children: TableRow[] = [];
    for (const connector of view.catalog.filter((c) => c.area === area)) {
      const whole = !term || connector.name.toLowerCase().includes(term);
      const operations = [
        ...new Set([...connector.operations, ...(extraOperations[connector.id] ?? [])]),
      ]
        .sort()
        .filter((operation) => whole || operation.toLowerCase().includes(term));
      if (!whole && operations.length === 0) continue;
      children.push({
        level: "connector",
        target: { area, connector_id: connector.id, operation: null },
        connector,
        match: !!term && whole,
      });
      for (const operation of operations)
        children.push({
          level: "action",
          target: { area, connector_id: connector.id, operation },
          connector,
          match: !!term,
        });
    }
    if (term && children.length === 0) continue;
    rows.push(
      {
        level: "driver",
        target: { area, connector_id: null, operation: null },
        connector: null,
        match: false,
      },
      ...children,
    );
  }
  return rows;
}
