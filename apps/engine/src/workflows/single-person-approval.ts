import type { Executor } from "../db/index.ts";
import { pairApprovalRequired } from "../identity/index.ts";

export const PAIR_APPROVAL_REQUIRED_MESSAGE =
  "this workspace needs two people to approve a workflow; start a pair approval with POST /v1/workflows/{id}/pair-approvals";

export async function refuseSinglePersonApproval(tx: Executor, tenant_id: string) {
  if (await pairApprovalRequired(tx, tenant_id))
    throw Object.assign(new Error(PAIR_APPROVAL_REQUIRED_MESSAGE), {
      code: "pair_approval_required",
    });
}
