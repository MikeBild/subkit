import type { Tool } from "@modelcontextprotocol/client";
import { z } from "zod";
import {
  actorOfPrincipal,
  getApprovalClasses,
  getEffectiveApproval,
  getExternalApprovals,
  isRejection,
  type OperationScope,
} from "../../api/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { can, denialHint } from "../../rbac/index.ts";
import type { ToolEnvelope } from "../../tools/index.ts";
import { zodToJsonSchema7 } from "../json-schema.ts";

export const SUBKIT_APPROVAL_RULES_TOOL_NAME = "subkit_approval_rules";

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
  const permission = getExternalApprovals.permission;
  if (!permission) return null;
  const decision = await can(db, { tenant_id: principal.tenant_id, principal, permission });
  if (decision.allow) return null;
  return failure(
    "forbidden",
    decision.reason ?? `permission_denied:${permission}`,
    denialHint(decision.detail, undefined),
  );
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
  const scope: OperationScope = {
    db: ctx.db,
    tenant_id: ctx.principal.tenant_id,
    principal: ctx.principal,
    actor: actorOfPrincipal(ctx.principal),
    request_source: "mcp",
  };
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
