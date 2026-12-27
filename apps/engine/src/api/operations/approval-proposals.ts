import { AUDIT_SOURCE_HEADER } from "@shared/audit-source.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import { type Executor, readOpenApprovals } from "../../db/index.ts";
import {
  type ApprovalChange,
  type OpenRuleProposal,
  openProposalsByRule,
  type ProposalSurface,
  ruleTargetLabel,
  summarizeApprovalChange,
} from "../../identity/index.ts";
import { decryptPreview, mintApprovalGrantUrl, requestApproval } from "../../tools/index.ts";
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
    approval_change: {
      change,
      summary,
      proposed_by: { id: person.id, label: person.email ?? person.id },
      proposed_via,
      labels: Object.fromEntries(
        change.kind === "rules"
          ? change.changes.map((row) => [row.rule_id, ruleTargetLabel(row, names)])
          : change.changes.map((row) => [row.class, row.class]),
      ),
    },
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

export async function readOpenRuleProposals(
  db: Executor,
  tenant_id: string,
): Promise<Record<string, OpenRuleProposal[]>> {
  const rows = await readOpenApprovals(db, tenant_id, WORKSPACE_APPROVAL_CHANGE_TOOL);
  return openProposalsByRule(
    rows.flatMap((row) => {
      const proposal = decryptPreview(row)?.approval_change;
      return proposal
        ? [
            {
              approval_id: row.id,
              expires_at: new Date(row.expires_at).toISOString(),
              proposed_via: proposal.proposed_via,
              summary: proposal.summary,
              change: proposal.change as ApprovalChange,
            },
          ]
        : [];
    }),
  );
}

export type ReissuedProposalLink =
  | { readonly ok: true; readonly approval_url: string; readonly expires_at: string }
  | { readonly ok: false; readonly error: "proposal_not_open" | "engine_public_url_missing" };

export async function reissueProposalLink(
  db: Executor,
  tenant_id: string,
  approval_id: string,
): Promise<ReissuedProposalLink> {
  const minted = await mintApprovalGrantUrl({
    db,
    approval: { id: approval_id, tenant_id },
    tool: WORKSPACE_APPROVAL_CHANGE_TOOL,
  });
  if (minted.ok)
    return {
      ok: true,
      approval_url: minted.url,
      expires_at: new Date(minted.expires_at).toISOString(),
    };
  return {
    ok: false,
    error: minted.error === "approval_not_pending" ? "proposal_not_open" : minted.error,
  };
}
