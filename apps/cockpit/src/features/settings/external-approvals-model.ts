import type { Translate, TranslationKey } from "@/lib/i18n";

export interface CoverageRule {
  area: string;
  connector_id: string | null;
  operation: string | null;
  mode: "ask" | "allow";
}

export interface RuleCoverageLine {
  id: string;
  mode: "ask" | "allow";
  text: string;
  uses: number;
}

export function approvalRuleId(rule: Omit<CoverageRule, "mode">): string {
  return [rule.area, rule.connector_id ?? "*", rule.operation ?? "*"].join("|");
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
      text: t(COVERS[rule.mode][scope], {
        area: areaLabel(rule.area, t),
        connector: connector ?? areaLabel(rule.area, t),
        operation: rule.operation ?? "",
      }),
    };
  });
}
