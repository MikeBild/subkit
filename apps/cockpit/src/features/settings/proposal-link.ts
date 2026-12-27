import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";

export type ProposalOpenOutcome =
  | { readonly kind: "opened" }
  | { readonly kind: "closed" }
  | { readonly kind: "failed" };

export interface ProposalLinkDeps {
  readonly request: (approval_id: string) => Promise<{ approval_url: string }>;
  readonly navigate: (url: string) => void;
}

const defaultDeps: ProposalLinkDeps = {
  request: (id) =>
    apiCall("post", "/v1/workspace/approval-rules/proposals/{id}/link", { path: { id } }),
  navigate: (url) => window.location.assign(url),
};

export async function openProposal(
  approval_id: string,
  deps: ProposalLinkDeps = defaultDeps,
): Promise<ProposalOpenOutcome> {
  try {
    const { approval_url } = await deps.request(approval_id);
    deps.navigate(approval_url);
    return { kind: "opened" };
  } catch (error) {
    if (error instanceof ApiError && error.code === "proposal_not_open") return { kind: "closed" };
    return { kind: "failed" };
  }
}
