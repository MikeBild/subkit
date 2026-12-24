import { AUDIT_SOURCE_HEADER } from "@shared/audit-source.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  type ApprovalChange,
  type ProposalSurface,
  summarizeApprovalChange,
} from "../../identity/index.ts";
import { requestApproval } from "../../tools/index.ts";
import { type OperationScope, type Rejection, reject } from "./index.ts";

export const WORKSPACE_APPROVAL_CHANGE_TOOL = "workspace_approval_change";

export interface ApprovalProposalArgs {
  readonly change: ApprovalChange;
  readonly proposed_via: ProposalSurface;
  readonly summary: string;
}

export function isBrowserSession(principal: ResolvedPrincipal): boolean {
  return principal.auth_source?.kind === "browser_session";
}

export function proposalSurface(scope: OperationScope): ProposalSurface {
  if (scope.request_source === "mcp") return "mcp";
  return scope.request?.headers.get(AUDIT_SOURCE_HEADER) === "sk_cli" ? "cli" : "http";
}

export async function proposeApprovalChange(
  scope: OperationScope,
  person: ResolvedPrincipal,
  change: ApprovalChange,
  names: ReadonlyMap<string, string>,
): Promise<Rejection> {
  const proposed_via = proposalSurface(scope);
  const summary = summarizeApprovalChange(change, names);
  const approval_id = crypto.randomUUID();
  const args: ApprovalProposalArgs = { change, proposed_via, summary };
  const requested = await requestApproval({
    db: scope.db,
    principal: person,
    approval_id,
    tool: WORKSPACE_APPROVAL_CHANGE_TOOL,
    surface: "mcp",
    via: proposed_via === "mcp" ? "mcp" : "api",
    reason: "workspace_change_rule",
    approval_class: "settings_rights",
    execution_mode: null,
    args: args as unknown as Record<string, unknown>,
  });
  return reject.conflict(
    `An administrator must confirm this change in the browser: ${summary}`,
    {
      needs_confirm: true,
      approval_id,
      approval_url: requested.approval_url,
      summary,
      proposed_via,
      change,
    },
    "approval_required",
  );
}
