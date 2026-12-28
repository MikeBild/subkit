import {
  type ApprovalClass,
  FIXED_APPROVAL_CLASSES,
  SWITCHABLE_APPROVAL_CLASSES,
} from "@shared/approval-classes.ts";
import { z } from "zod";
import type { Executor } from "../db/index.ts";
import { logger, scrubString } from "../logging/index.ts";
import { isUuid } from "../utils/index.ts";
import {
  type AuthorityChange,
  AuthorityChangeSchema,
  pendingAuthorityChange,
} from "../workflows/public/authority-change.ts";
import {
  findApprovalAuthorityFacts,
  findApprovalTargetConnectors,
  findApprovalTargetWorkflow,
} from "./persistence/approval-subject.ts";
import { ARGS_CONFIRM_ID_KEY, ARGS_CONFIRM_KEY } from "./policy.ts";
import type { ConfirmReason } from "./types.ts";

const ACTION_TEXT_LIMIT = 160;
const ACTION_INPUT_LIMIT = 8;

export const APPROVAL_REASONS = [
  "inline_credential",
  "workspace_external_rule",
  "workspace_change_rule",
  "connector_trust",
  "authority_covered",
  "user_instruction",
  "standing_rule",
  "never_gate",
  "write_gate",
  "ask_before_writing",
  "conversation_override",
  "computed_from_input",
  "tool_default",
  "category_default",
  "held_writes",
  "creation_preparation",
] as const satisfies readonly ConfirmReason[];

const DIRECT_REQUEST_TOOLS = new Set(["call_connector", "probe_connector"]);
const ENVIRONMENT_BOUND_TOOLS = new Set([...DIRECT_REQUEST_TOOLS, "run_workflow", "run_task"]);
const EXTERNAL_MCP_TOOL = /^mcp_(.+?)__.+$/;
const SHOWN_INPUT_KEYS = new Set(["id", "slug", "name", "environment", "version", "method"]);

const ActionTargetSchema = z
  .object({
    kind: z.enum(["workflow", "connector"]),
    id: z.string().uuid().nullable(),
    name: z.string().nullable(),
    slug: z.string().nullable(),
    environment: z.enum(["dev", "prod"]).nullable(),
  })
  .strict();

export const ApprovalActionSchema = z
  .object({
    reason: z.enum(APPROVAL_REASONS),
    confirmation_reason: z
      .object({
        class: z.string(),
        rule_id: z.string(),
        scope: z.enum(["workspace", "driver", "connector", "action", "builtin", "workflow"]),
        change_url: z.string(),
      })
      .strict()
      .optional(),
    egress_target: z
      .object({
        class: z.literal("egress"),
        area: z.string(),
        connector_id: z.string().uuid(),
        operation: z.string().min(1),
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    approval_class: z.enum([...SWITCHABLE_APPROVAL_CLASSES, ...FIXED_APPROVAL_CLASSES]).nullable(),
    environment_bound: z.boolean(),
    target: ActionTargetSchema.nullable(),
    inputs: z
      .array(z.object({ key: z.string(), value: z.string() }).strict())
      .max(ACTION_INPUT_LIMIT),
    omitted_inputs: z.number().int().min(0),
    authority_change: AuthorityChangeSchema.optional(),
  })
  .strict();
export type ApprovalAction = z.infer<typeof ApprovalActionSchema>;
export type ApprovalActionTarget = z.infer<typeof ActionTargetSchema>;

const text = (value: string): string => {
  const scrubbed = scrubString(value);
  return scrubbed.length > ACTION_TEXT_LIMIT
    ? `${scrubbed.slice(0, ACTION_TEXT_LIMIT)}…`
    : scrubbed;
};

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value : null;

export function isExternalRequestTool(tool: string): boolean {
  return DIRECT_REQUEST_TOOLS.has(tool) || EXTERNAL_MCP_TOOL.test(tool);
}

export function isEnvironmentBoundTool(tool: string): boolean {
  return ENVIRONMENT_BOUND_TOOLS.has(tool) || tool.startsWith("wf_") || isExternalRequestTool(tool);
}

const shownInputKey = (key: string): boolean =>
  SHOWN_INPUT_KEYS.has(key) || key.endsWith("_id") || key.endsWith("_slug");

export function approvalInputs(args: Record<string, unknown>): {
  inputs: ApprovalAction["inputs"];
  omitted_inputs: number;
} {
  const inputs: { key: string; value: string }[] = [];
  let omitted = 0;
  for (const [key, value] of Object.entries(args)) {
    if (key === ARGS_CONFIRM_KEY || key === ARGS_CONFIRM_ID_KEY || value === undefined) continue;
    const shown =
      shownInputKey(key) &&
      (typeof value === "string" || typeof value === "number" || typeof value === "boolean");
    if (!shown || inputs.length >= ACTION_INPUT_LIMIT) {
      omitted += 1;
      continue;
    }
    inputs.push({ key: text(key), value: text(String(value)) });
  }
  return { inputs, omitted_inputs: omitted };
}

function targetRefs(tool: string, args: Record<string, unknown>) {
  const workflowTool = tool.includes("workflow");
  const connectorTool = tool.includes("connector");
  return {
    workflowId: str(args.workflow_id) ?? (workflowTool ? str(args.id) : null),
    workflowSlug: str(args.workflow_slug) ?? (workflowTool ? str(args.slug) : null),
    connectorId: str(args.connector_id) ?? (connectorTool ? str(args.id) : null),
    connectorSlug:
      str(args.connector_slug) ??
      (connectorTool ? str(args.slug) : null) ??
      EXTERNAL_MCP_TOOL.exec(tool)?.[1] ??
      null,
  };
}

function refOf(id: string | null, slug: string | null) {
  if (id && isUuid(id)) return { id };
  return slug ? { slug } : null;
}

async function captureTarget(
  db: Executor,
  tenant_id: string,
  tool: string,
  args: Record<string, unknown>,
): Promise<ApprovalActionTarget | null> {
  const refs = targetRefs(tool, args);
  const connectorRef = refOf(refs.connectorId, refs.connectorSlug);
  if (connectorRef) {
    const rows = await findApprovalTargetConnectors(db, tenant_id, connectorRef);
    const wanted = str(args.environment);
    const row =
      rows.length === 1 ? rows[0] : rows.find((candidate) => candidate.environment === wanted);
    return {
      kind: "connector",
      id: row?.id ?? ("id" in connectorRef ? connectorRef.id : null),
      name: row ? text(row.name) : null,
      slug: row ? text(row.slug) : "slug" in connectorRef ? text(connectorRef.slug) : null,
      environment: row?.environment ?? null,
    };
  }
  const workflowRef = refOf(refs.workflowId, refs.workflowSlug);
  if (!workflowRef) return null;
  const row = await findApprovalTargetWorkflow(db, tenant_id, workflowRef);
  return {
    kind: "workflow",
    id: row?.id ?? ("id" in workflowRef ? workflowRef.id : null),
    name: row ? text(row.name) : null,
    slug: row ? text(row.slug) : "slug" in workflowRef ? text(workflowRef.slug) : null,
    environment: null,
  };
}

function runWorkflowRef(tool: string, args: Record<string, unknown>) {
  if (tool === "run_workflow") {
    const workflow = str(args.workflow);
    return workflow ? refOf(isUuid(workflow) ? workflow : null, workflow) : null;
  }
  return tool.startsWith("wf_") ? { slug: tool.slice("wf_".length) } : null;
}

export async function captureAuthorityChange(input: {
  readonly db: Executor;
  readonly tenant_id: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
}): Promise<AuthorityChange | null> {
  const ref = runWorkflowRef(input.tool, input.args);
  if (!ref) return null;
  const environment =
    input.args.environment === "dev" || input.args.environment === "prod"
      ? input.args.environment
      : null;
  try {
    const facts = await findApprovalAuthorityFacts(input.db, input.tenant_id, ref);
    return facts ? pendingAuthorityChange(facts, environment) : null;
  } catch (error) {
    logger.warn({
      module: "tools",
      action: "approval.authority_change_unresolved",
      msg: "could not read how the workflow version grew beyond its last approval; the approval shows no comparison",
      tenant_id: input.tenant_id,
      tool: input.tool,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function captureApprovalAction(input: {
  readonly db: Executor;
  readonly tenant_id: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly reason: ConfirmReason;
  readonly confirmation_reason?: ApprovalAction["confirmation_reason"];
  readonly egress_target?: ApprovalAction["egress_target"];
  readonly approval_class: ApprovalClass | null;
}): Promise<ApprovalAction> {
  const { db, tenant_id, tool, args, reason } = input;
  const authorityChange = await captureAuthorityChange({ db, tenant_id, tool, args });
  return {
    reason,
    ...(input.confirmation_reason ? { confirmation_reason: input.confirmation_reason } : {}),
    ...(input.egress_target ? { egress_target: input.egress_target } : {}),
    approval_class: input.approval_class,
    environment_bound: isEnvironmentBoundTool(tool),
    target: await captureTarget(db, tenant_id, tool, args),
    ...approvalInputs(args),
    ...(authorityChange ? { authority_change: authorityChange } : {}),
  };
}
