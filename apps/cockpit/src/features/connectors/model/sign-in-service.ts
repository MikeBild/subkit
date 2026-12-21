import { ApiError } from "@/api/client";

export function unconfirmedSignInService(failure: unknown): string | null {
  if (!(failure instanceof ApiError) || failure.code !== "mcp_oauth_issuer_unconfirmed")
    return null;
  const issuer = failure.details?.issuer;
  return typeof issuer === "string" && URL.canParse(issuer) ? issuer : null;
}
