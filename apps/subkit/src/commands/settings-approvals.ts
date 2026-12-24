import { printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import pc from "picocolors";
import type {
  WorkspaceApprovalClasses,
  WorkspaceApprovalRules,
  WorkspaceEffectiveApproval,
} from "../engine-client/settings.ts";
import { engineCommandArgs, makeClientFromArgs, withCommandErrors } from "./command-runtime.ts";

type Rule = WorkspaceApprovalRules["rules"][number];
type Decision = WorkspaceEffectiveApproval["operational"];

function ruleTarget(rule: Rule, rules: WorkspaceApprovalRules): string {
  if (rule.area === "workspace") return "whole workspace";
  const connector = rule.connector_id
    ? (rules.catalog.find((c) => c.id === rule.connector_id)?.name ?? rule.connector_id)
    : `every ${rule.area} connector`;
  return rule.operation ? `${connector} · ${rule.operation}` : connector;
}

export function formatApprovalRules(rules: WorkspaceApprovalRules): string {
  const lines = [
    `${pc.bold("Workspace approval rules")} ${pc.dim(`(revision ${rules.revision})`)}`,
  ];
  if (rules.rules.length === 0) lines.push(pc.dim("  No rules. The defaults apply."));
  for (const rule of rules.rules) {
    const kind = rule.class === "egress" ? "Egress" : "Operational";
    const mode = rule.mode === "allow" ? pc.green("allow") : pc.yellow("ask");
    lines.push(`  ${kind.padEnd(12)} ${mode.padEnd(14)} ${ruleTarget(rule, rules)}`);
  }
  return `${lines.join("\n")}\n`;
}

export function formatApprovalClasses(classes: WorkspaceApprovalClasses): string {
  const lines = [`${pc.bold("How often SubKit asks")} ${pc.dim(`(profile ${classes.profile})`)}`];
  for (const [id, mode] of Object.entries(classes.classes))
    lines.push(`  ${id.padEnd(20)} ${mode === "allow" ? pc.green("allow") : pc.yellow("ask")}`);
  for (const id of classes.fixed)
    lines.push(`  ${id.padEnd(20)} ${pc.yellow("ask")} ${pc.dim("(fixed)")}`);
  return `${lines.join("\n")}\n`;
}

function describeDecision(decision: Decision): string {
  const mode = decision.mode === "allow" ? pc.green("allow") : pc.yellow("ask");
  return decision.decided_by === "rule"
    ? `${mode} ${pc.dim(`decided by the ${decision.level} rule`)}`
    : `${mode} ${pc.dim("default, no rule matches")}`;
}

export function formatEffectiveApproval(effective: WorkspaceEffectiveApproval): string {
  const { target } = effective;
  return [
    `${pc.bold("Effective rule")} ${pc.dim(`(revision ${effective.revision})`)}`,
    `  target       ${target.area} · ${target.connector_id}${target.operation ? ` · ${target.operation}` : ""}`,
    `  operational  ${describeDecision(effective.operational)}`,
    `  egress       ${describeDecision(effective.egress)}`,
    "",
  ].join("\n");
}

const rulesCommand = defineCommand({
  meta: { name: "rules", description: "Read the workspace approval rules (administrators)" },
  args: engineCommandArgs,
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const rules = await client.getWorkspaceApprovalRules();
        if (args.json) return printJson(rules);
        process.stdout.write(formatApprovalRules(rules));
      },
      { json: Boolean(args.json) },
    );
  },
});

const classesCommand = defineCommand({
  meta: { name: "classes", description: "Read how often SubKit asks, per kind of confirmation" },
  args: engineCommandArgs,
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const classes = await client.getWorkspaceApprovalClasses();
        if (args.json) return printJson(classes);
        process.stdout.write(formatApprovalClasses(classes));
      },
      { json: Boolean(args.json) },
    );
  },
});

const effectiveCommand = defineCommand({
  meta: {
    name: "effective",
    description: "Show which rule decides one connector action, and at which level",
  },
  args: {
    ...engineCommandArgs,
    connector: { type: "string" as const, required: true, description: "Connector id" },
    operation: {
      type: "string" as const,
      description: "The action, e.g. 'POST /v1/messages', a driver operation or an MCP tool",
    },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const effective = await client.getEffectiveApproval({
          connector_id: args.connector as string,
          ...(args.operation ? { operation: args.operation as string } : {}),
        });
        if (args.json) return printJson(effective);
        process.stdout.write(formatEffectiveApproval(effective));
      },
      { json: Boolean(args.json) },
    );
  },
});

export const settingsApprovalsCommand = defineCommand({
  meta: {
    name: "approvals",
    description: "Read workspace approval rules, how often SubKit asks, and the effective rule",
  },
  subCommands: { rules: rulesCommand, classes: classesCommand, effective: effectiveCommand },
});
