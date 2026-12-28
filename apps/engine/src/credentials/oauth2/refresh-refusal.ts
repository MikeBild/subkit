import {
  isOAuthClientRejectedCode,
  OAUTH_REFRESH_TOKEN_REJECTED_REASON,
  type OAuthClientRejectedCode,
  oauthClientRejectedReason,
} from "@shared/oauth-client-rejection.ts";

export type RefreshRefusal =
  | { kind: "client_rejected"; code: OAuthClientRejectedCode }
  | { kind: "sign_in_rejected" }
  | { kind: "temporary" };

const SIGN_IN_REJECTED_CODES: ReadonlySet<string> = new Set([
  "invalid_grant",
  "NotAuthorizedException",
]);

const REJECTING_STATUSES: ReadonlySet<number> = new Set([400, 401, 403]);

export function classifyRefreshRefusal(err: unknown): RefreshRefusal {
  if (err === null || typeof err !== "object") return { kind: "temporary" };
  const { error, error_code, status } = err as {
    error?: unknown;
    error_code?: unknown;
    status?: unknown;
  };
  if (isOAuthClientRejectedCode(error)) return { kind: "client_rejected", code: error };
  if (typeof error === "string")
    return SIGN_IN_REJECTED_CODES.has(error) ? { kind: "sign_in_rejected" } : { kind: "temporary" };
  if (
    error_code === "credential_response_rejected" &&
    typeof status === "number" &&
    REJECTING_STATUSES.has(status)
  )
    return { kind: "sign_in_rejected" };
  return { kind: "temporary" };
}

export function refreshRefusalReason(
  refusal: Exclude<RefreshRefusal, { kind: "temporary" }>,
): string {
  return refusal.kind === "client_rejected"
    ? oauthClientRejectedReason(refusal.code)
    : OAUTH_REFRESH_TOKEN_REJECTED_REASON;
}
