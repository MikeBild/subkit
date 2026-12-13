import type { Translate, TranslationKey } from "@/lib/i18n";

export interface CoverageRule {
  class?: "egress" | undefined;
  area: string;
  connector_id: string | null;
  operation: string | null;
  mode: "ask" | "allow";
}

export interface ExistingResource {
  id: string;
  name: string;
  kind: string;
}

export interface RuleCoverageLine {
  id: string;
  mode: "ask" | "allow";
  text: string;
  uses: number;
  notYet: ExistingResource[];
}

export interface ExistingResources {
  legacy: readonly ExistingResource[];
  areaOf: (connectorId: string) => string | undefined;
}

function connectorsNotYetCovered(
  rule: CoverageRule,
  existing: ExistingResources | undefined,
): ExistingResource[] {
  if (!existing || rule.class === "egress") return [];
  return existing.legacy.filter(
    (item) =>
      item.kind === "connector" &&
      (rule.connector_id
        ? item.id === rule.connector_id
        : rule.area === "workspace" || existing.areaOf(item.id) === rule.area),
  );
}

const HTTP_TARGET = /^(GET|HEAD|POST|PUT|PATCH|DELETE)\s+(\/\S*|https?:\/\/\S+)$/i;

export function httpRuleTarget(value: string, origin: string | null): string | null {
  const match = HTTP_TARGET.exec(value.trim());
  if (!match) return null;
  const method = match[1]!.toUpperCase();
  const target = match[2]!;
  if (target.startsWith("/")) return `${method} ${target}`;
  if (!origin || !URL.canParse(target) || new URL(target).origin !== origin) return null;
  return `${method} ${target}`;
}

export function existingOutsideRules(existing: ExistingResources | undefined): ExistingResource[] {
  return existing ? existing.legacy.filter((item) => item.kind !== "connector") : [];
}

export function approvalRuleId(rule: Omit<CoverageRule, "mode">): string {
  const target = [rule.area, rule.connector_id ?? "*", rule.operation ?? "*"].join("|");
  return rule.class === "egress" ? `egress|${target}` : target;
}

const AREA_KEYS: Record<string, TranslationKey> = {
  local_browser: "workspace.approvals.browser",
  local_files: "workspace.approvals.files",
  local_computer: "workspace.approvals.computer",
};

function areaLabel(area: string, t: Translate): string {
  if (area === "postgres") return "SQL";
  const key = AREA_KEYS[area];
  return key ? t(key) : area.toUpperCase();
}

type CoverageScope = "workspace" | "area" | "connector" | "operation";

const COVERS: Record<"ask" | "allow", Record<CoverageScope, TranslationKey>> = {
  allow: {
    workspace: "workspace.approvals.covers.allowWorkspace",
    area: "workspace.approvals.covers.allowArea",
    connector: "workspace.approvals.covers.allowConnector",
    operation: "workspace.approvals.covers.allowOperation",
  },
  ask: {
    workspace: "workspace.approvals.covers.askWorkspace",
    area: "workspace.approvals.covers.askArea",
    connector: "workspace.approvals.covers.askConnector",
    operation: "workspace.approvals.covers.askOperation",
  },
};

export function ruleCoverageLines(
  rules: readonly CoverageRule[],
  connectorName: (id: string) => string | undefined,
  uses: Readonly<Record<string, number>>,
  t: Translate,
  existing?: ExistingResources,
): RuleCoverageLine[] {
  return rules.map((rule) => {
    const id = approvalRuleId(rule);
    const connector = rule.connector_id
      ? (connectorName(rule.connector_id) ?? t("workspace.approvals.covers.unknownConnector"))
      : null;
    const scope: CoverageScope =
      rule.area === "workspace"
        ? "workspace"
        : rule.operation
          ? "operation"
          : connector
            ? "connector"
            : "area";
    return {
      id,
      mode: rule.mode,
      uses: uses[id] ?? 0,
      notYet: connectorsNotYetCovered(rule, existing),
      text:
        rule.class === "egress"
          ? t(
              rule.mode === "allow"
                ? "workspace.approvals.egressAllow"
                : "workspace.approvals.egressAsk",
              {
                target: [
                  scope === "workspace"
                    ? t("workspace.approvals.workspace")
                    : (connector ?? areaLabel(rule.area, t)),
                  rule.operation,
                ]
                  .filter(Boolean)
                  .join(" · "),
              },
            )
          : t(COVERS[rule.mode][scope], {
              area: areaLabel(rule.area, t),
              connector: connector ?? areaLabel(rule.area, t),
              operation: rule.operation ?? "",
            }),
    };
  });
}
