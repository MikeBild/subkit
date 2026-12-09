import { z } from "@hono/zod-openapi";

import { AuditAction } from "../../audit/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  changeMcpChangesWithoutGrant,
  MCP_CHANGES_POLICY,
  mcpChangesWithoutGrant,
} from "../../identity/index.ts";
import { requireBrowserSession } from "./browser-session.ts";
import { defineOperation, isRejection, type Rejection, reject } from "./index.ts";

const path = "/v1/workspace/mcp-change-approvals";
const tags = ["settings"];

const output = z
  .object({
    without_grant: z
      .boolean()
      .describe(
        "True when reversible changes to SubKit that an AI client makes over MCP run without an approval link.",
      ),
    policy: z.literal(MCP_CHANGES_POLICY),
  })
  .openapi("WorkspaceMcpChangeApprovals");

const update = z
  .object({ without_grant: z.boolean() })
  .strict()
  .openapi("UpdateWorkspaceMcpChangeApprovalsBody");

type View = z.infer<typeof output>;

function administrator(
  principal: ResolvedPrincipal | null,
  tenant_id: string,
): ResolvedPrincipal | Rejection {
  if (!principal) return reject.unauthorized();
  const person = requireBrowserSession(
    principal,
    "Workspace approvals require an administrator session",
  );
  if (isRejection(person)) return person;
  if (!person.roles.includes("admin") || person.tenant_id !== tenant_id)
    return reject.status(403, "forbidden", "Tenant administrator required");
  return person;
}

export const getMcpChangeApprovals = defineOperation<null, View>({
  id: "workspace.mcp_change_approvals.get",
  summary: "Read whether AI clients may change SubKit without an approval link",
  permission: "rbac:write",
  effect: "read",
  async handler(scope) {
    const person = administrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    return {
      without_grant: await mcpChangesWithoutGrant(scope.db, scope.tenant_id),
      policy: MCP_CHANGES_POLICY,
    };
  },
  http: {
    method: "get",
    path,
    tags,
    response: output,
    errors: { 403: "Administrator required" },
    toInput: () => null,
    toBody: (v) => v,
  },
});

export const putMcpChangeApprovals = defineOperation<z.infer<typeof update>, View>({
  id: "workspace.mcp_change_approvals.put",
  summary: "Allow or stop reversible SubKit changes from AI clients without an approval link",
  permission: "rbac:write",
  effect: "write",
  audit: AuditAction.WORKSPACE_MCP_CHANGE_APPROVALS_CHANGED,
  async handler(scope, input) {
    const person = administrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    const changed = await changeMcpChangesWithoutGrant(scope.db, {
      tenant_id: scope.tenant_id,
      next: input.without_grant,
      actor_id: person.id,
    });
    return { without_grant: changed.without_grant, policy: MCP_CHANGES_POLICY };
  },
  http: {
    method: "put",
    path,
    tags,
    description:
      "Only reversible create and update tools called directly over MCP are covered. Deleting, revoking, accepting proposals, inputs with credentials, full connector responses and people with “Ask before writing” still ask. Every skipped approval is audited as `approval.skipped_by_policy`.",
    body: update,
    response: output,
    errors: { 403: "Administrator required" },
    toInput: ({ json }) => json as z.infer<typeof update>,
    toBody: (v) => v,
  },
});
