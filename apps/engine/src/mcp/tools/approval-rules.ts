import type { Tool } from "@modelcontextprotocol/client";
import { z } from "zod";
import type { OperationScope, Rejection } from "../../api/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { can, denialHint } from "../../rbac/index.ts";
import type { ToolEnvelope } from "../../tools/index.ts";
import { zodToJsonSchema7 } from "../json-schema.ts";

export const SUBKIT_APPROVAL_RULES_TOOL_NAME = "subkit_approval_rules";

const operations = () => import("../../api/index.ts");

const ReadApprovalRulesInput = z
  .object({
    connector_id: z
      .string()
      .uuid()
      .optional()
      .describe(
        "With a connector: also return which rule decides an action on it, and at which level.",
      ),
    operation: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe(
        "The action on the connector, e.g. `POST /v1/messages`, a driver operation or an MCP tool. Needs connector_id.",
      ),
  })
  .strict();

export const subkitApprovalRulesMcpTool: Tool = {
  name: SUBKIT_APPROVAL_RULES_TOOL_NAME,
  description:
    "Read the workspace approval rules (the same answer as GET /v1/workspace/approval-rules: rules, revision, connector catalog) and how often SubKit asks (GET /v1/workspace/approval-classes). With connector_id, also return the effective rule for that action: the deciding row and its level (action, connector, driver or workspace) for the operational class and for Egress. Administrators only. Changing rules needs a person in the browser.",
  inputSchema: zodToJsonSchema7(ReadApprovalRulesInput) as Tool["inputSchema"],
  annotations: {
    title: "Approval rules",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
};

function failure(code: string, message: string, hint?: string): ToolEnvelope {
  return { status: "error", error_code: code, message, ...(hint ? { hint } : {}) };
}

async function permissionRefusal(
  db: Db,
  principal: ResolvedPrincipal,
): Promise<ToolEnvelope | null> {
  const permission = (await operations()).getExternalApprovals.permission;
  if (!permission) return null;
  const decision = await can(db, { tenant_id: principal.tenant_id, principal, permission });
  if (decision.allow) return null;
  return failure(
    "forbidden",
    decision.reason ?? `permission_denied:${permission}`,
    denialHint(decision.detail, undefined),
  );
}

function mcpScope(ctx: { db: Db; principal: ResolvedPrincipal }): OperationScope {
  return {
    db: ctx.db,
    tenant_id: ctx.principal.tenant_id,
    principal: ctx.principal,
    actor: { id: ctx.principal.id, type: ctx.principal.kind },
    request_source: "mcp",
  };
}

export async function invokeReadApprovalRules(
  ctx: { db: Db; principal: ResolvedPrincipal },
  args: Record<string, unknown>,
): Promise<ToolEnvelope> {
  const parsed = ReadApprovalRulesInput.safeParse(args);
  if (!parsed.success)
    return failure("invalid_arguments", parsed.error.issues[0]?.message ?? "invalid arguments");
  if (parsed.data.operation && !parsed.data.connector_id)
    return failure("invalid_arguments", "operation needs connector_id");
  const refused = await permissionRefusal(ctx.db, ctx.principal);
  if (refused) return refused;
  const scope = mcpScope(ctx);
  const { getApprovalClasses, getEffectiveApproval, getExternalApprovals, isRejection } =
    await operations();
  const rules = await getExternalApprovals.handler(scope, null);
  if (isRejection(rules)) return failure(rules.code, rules.message);
  const classes = await getApprovalClasses.handler(scope, null);
  if (isRejection(classes)) return failure(classes.code, classes.message);
  const { connector_id, operation } = parsed.data;
  if (!connector_id) return { status: "ok", data: { rules, classes } };
  const effective = await getEffectiveApproval.handler(scope, {
    connector_id,
    ...(operation ? { operation } : {}),
  });
  if (isRejection(effective)) return failure(effective.code, effective.message);
  return { status: "ok", data: { rules, classes, effective } };
}

export const SUBKIT_PROPOSE_APPROVAL_CHANGE_TOOL_NAME = "subkit_propose_approval_change";

const ProposeApprovalChangeInput = z
  .object({
    rules: z
      .object({
        revision: z.number().int().nonnegative(),
        rules: z
          .array(
            z.object({
              class: z.literal("egress").optional(),
              area: z.string(),
              connector_id: z.string().uuid().nullable(),
              operation: z.string().nullable(),
              mode: z.enum(["ask", "allow"]),
            }),
          )
          .max(4096),
        adopt: z.array(z.string().uuid()).max(4096).optional(),
      })
      .optional()
      .describe(
        "The complete new rule list, as PUT /v1/workspace/approval-rules takes it, with the revision you read.",
      ),
    classes: z
      .union([
        z.object({ profile: z.enum(["careful", "standard", "quick"]) }),
        z.object({ classes: z.record(z.string(), z.enum(["ask", "allow"])) }),
      ])
      .optional()
      .describe(
        "A preset ({profile}) or ask/allow per kind ({classes}), as PUT /v1/workspace/approval-classes takes it.",
      ),
  })
  .strict();

export const subkitProposeApprovalChangeMcpTool: Tool = {
  name: SUBKIT_PROPOSE_APPROVAL_CHANGE_TOOL_NAME,
  description:
    "Propose a change to the workspace approval rules or to how often SubKit asks. Nothing changes yet: the change is validated like PUT and stored as a proposal, and the answer is approval_required with approval_url and a plain-language summary. Show approval_url to the person; an administrator approves or declines it in the browser. Pass either rules (the complete new list with the revision from subkit_approval_rules) or classes.",
  inputSchema: zodToJsonSchema7(ProposeApprovalChangeInput) as Tool["inputSchema"],
  annotations: {
    title: "Propose approval rule change",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
};

function proposalEnvelope(outcome: Rejection): ToolEnvelope {
  if (outcome.code !== "approval_required") return failure(outcome.code, outcome.message);
  return {
    status: "error",
    error_code: outcome.code,
    message: `${outcome.message} Open ${String(outcome.details?.approval_url ?? "the approval page")} to decide.`,
    details: outcome.details,
  };
}

export async function invokeProposeApprovalChange(
  ctx: { db: Db; principal: ResolvedPrincipal },
  args: Record<string, unknown>,
): Promise<ToolEnvelope> {
  const parsed = ProposeApprovalChangeInput.safeParse(args);
  if (!parsed.success)
    return {
      status: "error",
      error_code: "bad_request",
      message: "request validation failed",
      details: parsed.error.flatten(),
    };
  const { rules, classes } = parsed.data;
  if (!rules === !classes)
    return failure("bad_request", "Pass either rules or classes, not both and not neither.");
  const refused = await permissionRefusal(ctx.db, ctx.principal);
  if (refused) return refused;
  const scope = mcpScope(ctx);
  const api = await operations();
  const body = rules
    ? api.RulesUpdateSchema.safeParse({
        expected_tenant_id: scope.tenant_id,
        revision: rules.revision,
        rules: rules.rules,
        adopt: rules.adopt ?? [],
      })
    : api.ClassesUpdateSchema.safeParse(classes);
  if (!body.success)
    return {
      status: "error",
      error_code: "bad_request",
      message: "request validation failed",
      details: body.error.flatten(),
    };
  const outcome =
    "expected_tenant_id" in body.data
      ? await api.putExternalApprovals.handler(scope, body.data)
      : await api.putApprovalClasses.handler(scope, body.data);
  if (api.isRejection(outcome)) return proposalEnvelope(outcome);
  return failure("unexpected_apply", "The change was applied without a browser confirmation.");
}
