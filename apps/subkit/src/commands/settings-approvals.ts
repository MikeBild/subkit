import { readFile } from "node:fs/promises";
import { isEngineError } from "@cli-core/errors.ts";
import { printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import pc from "picocolors";
import type {
  WorkspaceApprovalClasses,
  WorkspaceApprovalClassesProposal,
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
  switch (decision.decided_by) {
    case "rule":
      return `${mode} ${pc.dim(`decided by the ${decision.level} rule`)}`;
    case "not_adopted":
      return `${mode} ${pc.dim("default, the rules do not reach this connector until it is adopted")}`;
    default:
      return `${mode} ${pc.dim("default, no rule matches")}`;
  }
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

export interface ProposalAnswer {
  readonly approval_id: string;
  readonly approval_url: string | null;
  readonly summary: string;
}

export function proposalAnswer(err: unknown): ProposalAnswer | null {
  if (!isEngineError(err) || err.code !== "approval_required") return null;
  const details = (err.details ?? {}) as Record<string, unknown>;
  if (typeof details.approval_id !== "string") return null;
  return {
    approval_id: details.approval_id,
    approval_url: typeof details.approval_url === "string" ? details.approval_url : null,
    summary: typeof details.summary === "string" ? details.summary : "",
  };
}

export function formatProposal(answer: ProposalAnswer): string {
  return [
    `${pc.yellow("!")} Proposed, nothing changed yet. An administrator confirms it in the browser:`,
    `  ${answer.approval_url ?? "(no link; open Settings → Team & costs → Rules)"}`,
    `  ${answer.summary}`,
    "",
  ].join("\n");
}

async function propose(json: boolean, send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
    process.stdout.write("Applied.\n");
  } catch (err) {
    const answer = proposalAnswer(err);
    if (!answer) throw err;
    process.exitCode = 3;
    if (json) return printJson({ approval_required: true, ...answer });
    process.stdout.write(formatProposal(answer));
  }
}

export function parseClassesProposal(args: {
  profile?: string;
  set?: string;
}): WorkspaceApprovalClassesProposal {
  if (args.profile) return { profile: args.profile as "careful" | "standard" | "quick" };
  if (!args.set) throw new Error("Pass --profile careful|standard|quick or --set kind=ask|allow,…");
  const classes = Object.fromEntries(
    args.set.split(",").map((pair) => {
      const [id, mode] = pair.split("=").map((part) => part.trim());
      if (!id || (mode !== "ask" && mode !== "allow"))
        throw new Error(`Use kind=ask or kind=allow, got "${pair}"`);
      return [id, mode];
    }),
  );
  return { classes: classes as WorkspaceApprovalClasses["classes"] };
}

const proposeRulesCommand = defineCommand({
  meta: {
    name: "rules",
    description:
      "Propose a new rule list from a JSON file ({revision, rules, adopt}); an administrator confirms it in the browser",
  },
  args: {
    ...engineCommandArgs,
    file: { type: "positional" as const, required: true, description: "JSON file" },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    const json = Boolean(args.json);
    return withCommandErrors(
      async () => {
        const body = JSON.parse(await readFile(args.file as string, "utf8")) as {
          revision: number;
          rules: WorkspaceApprovalRules["rules"];
          adopt?: string[];
        };
        const current = await client.getWorkspaceApprovalRules();
        await propose(json, () =>
          client.proposeWorkspaceApprovalRules({
            expected_tenant_id: current.tenant_id,
            revision: body.revision,
            rules: body.rules,
            adopt: body.adopt ?? [],
          }),
        );
      },
      { json },
    );
  },
});

const proposeClassesCommand = defineCommand({
  meta: {
    name: "classes",
    description:
      "Propose how often SubKit asks (--profile or --set runs=allow,sign_in=ask); an administrator confirms it in the browser",
  },
  args: {
    ...engineCommandArgs,
    profile: { type: "string" as const, description: "careful | standard | quick" },
    set: { type: "string" as const, description: "Comma-separated kind=ask|allow pairs" },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    const json = Boolean(args.json);
    return withCommandErrors(
      async () => {
        const body = parseClassesProposal({
          ...(args.profile ? { profile: args.profile as string } : {}),
          ...(args.set ? { set: args.set as string } : {}),
        });
        if ("classes" in body) {
          const current = await client.getWorkspaceApprovalClasses();
          body.classes = { ...current.classes, ...body.classes };
        }
        await propose(json, () => client.proposeWorkspaceApprovalClasses(body));
      },
      { json },
    );
  },
});

const proposeCommand = defineCommand({
  meta: {
    name: "propose",
    description:
      "Propose a change to approval rules; nothing changes until an administrator confirms it",
  },
  subCommands: { rules: proposeRulesCommand, classes: proposeClassesCommand },
});

export const settingsApprovalsCommand = defineCommand({
  meta: {
    name: "approvals",
    description:
      "Read workspace approval rules, how often SubKit asks and the effective rule; propose changes",
  },
  subCommands: {
    rules: rulesCommand,
    classes: classesCommand,
    effective: effectiveCommand,
    propose: proposeCommand,
  },
});
