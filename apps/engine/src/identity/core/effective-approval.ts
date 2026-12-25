import {
  type ApprovalRule,
  type ApprovalRuleTarget,
  governingRule,
} from "./approval-rule-match.ts";

export type RuleLevel = "action" | "connector" | "driver" | "workspace";
export type ApprovalMode = ApprovalRule["mode"];

export type EffectiveDecision<R extends ApprovalRule = ApprovalRule> =
  | {
      readonly decided_by: "rule";
      readonly mode: ApprovalMode;
      readonly level: RuleLevel;
      readonly rule: R;
    }
  | {
      readonly decided_by: "default" | "not_adopted";
      readonly mode: ApprovalMode;
      readonly level: null;
      readonly rule: null;
    };

export interface EffectiveApproval<R extends ApprovalRule = ApprovalRule> {
  readonly operational: EffectiveDecision<R>;
  readonly egress: EffectiveDecision<R>;
}

export type EffectiveTarget = Omit<ApprovalRuleTarget, "class">;

/**
 * Whether the workspace's operational rows reach the target's connector. A connector created
 * before the rules were first saved and not adopted is "not_adopted": its calls follow the
 * built-in default (a write asks, a read runs), whatever its rows say. Egress rows reach every
 * connector, the same as in the call decision (`describeExternalCall`).
 */
export type RuleParticipation = "governed" | "not_adopted";

export function ruleLevel(rule: ApprovalRuleTarget): RuleLevel {
  if (rule.operation) return "action";
  if (rule.connector_id) return "connector";
  return rule.area === "workspace" ? "workspace" : "driver";
}

function decide<R extends ApprovalRule>(
  rules: readonly R[],
  target: ApprovalRuleTarget,
  fallback: ApprovalMode,
): EffectiveDecision<R> {
  const rule = governingRule(rules, target);
  return rule
    ? { decided_by: "rule", mode: rule.mode, level: ruleLevel(rule), rule }
    : { decided_by: "default", mode: fallback, level: null, rule: null };
}

export function effectiveApproval<R extends ApprovalRule>(
  rules: readonly R[],
  target: EffectiveTarget,
  write: boolean,
  participation: RuleParticipation,
): EffectiveApproval<R> {
  const base = {
    area: target.area,
    connector_id: target.connector_id,
    operation: target.operation,
  };
  const fallback = write ? "ask" : "allow";
  return {
    operational:
      participation === "governed"
        ? decide(rules, base, fallback)
        : { decided_by: "not_adopted", mode: fallback, level: null, rule: null },
    egress: decide(rules, { ...base, class: "egress" }, "ask"),
  };
}

const READ_METHODS = ["GET", "HEAD", "LIST"];

export function operationWrites(area: string, operation: string | null): boolean {
  if (!operation) return true;
  switch (area) {
    case "http":
      return !READ_METHODS.includes(operation.split(" ")[0] ?? "");
    case "graphql":
      return operation !== "query";
    case "postgres":
      return operation !== "read";
    case "s3":
    case "sftp":
      return !READ_METHODS.includes(operation);
    default:
      return true;
  }
}
