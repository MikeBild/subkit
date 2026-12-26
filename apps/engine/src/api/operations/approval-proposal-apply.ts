import type { Executor } from "../../db/index.ts";
import { changeApprovalClasses } from "../../identity/index.ts";
import type { ApprovalChangePreview } from "../../tools/index.ts";
import { applyRulesProposal } from "./external-approvals.ts";
import { isRejection, type Rejection, reject } from "./index.ts";

export type AppliedProposal = { readonly applied: true } | Rejection;

export async function applyApprovalProposal(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly approval_id: string;
    readonly approver_id: string;
    readonly proposal: ApprovalChangePreview;
  },
): Promise<AppliedProposal> {
  const { proposal } = input;
  const provenance = {
    proposal_id: input.approval_id,
    proposed_by: proposal.proposed_by.id,
    proposed_via: proposal.proposed_via,
  };
  const change = proposal.change;
  if (change.kind === "rules") {
    const outcome = await applyRulesProposal(
      db,
      input.tenant_id,
      input.approver_id,
      change as Parameters<typeof applyRulesProposal>[3],
      provenance,
    );
    return isRejection(outcome) ? outcome : { applied: true };
  }
  const outcome = await changeApprovalClasses(db, {
    tenant_id: input.tenant_id,
    next: { ...change.next } as Parameters<typeof changeApprovalClasses>[1]["next"],
    actor_id: input.approver_id,
    expected: change.base,
    provenance,
  });
  if (outcome.stale)
    return reject.conflict(
      "How often SubKit asks changed after this proposal. Propose the change again.",
      undefined,
      "proposal_stale",
    );
  return { applied: true };
}
