export const OAUTH_CLIENT_REJECTED_CODES = [
  "deleted_client",
  "invalid_client",
  "unauthorized_client",
] as const;

export type OAuthClientRejectedCode = (typeof OAUTH_CLIENT_REJECTED_CODES)[number];

const REASON_PREFIX = "oauth2_client_rejected:";

export const OAUTH_REFRESH_TOKEN_REJECTED_REASON = "oauth2 refresh token rejected by the IdP";

export const OAUTH_CLIENT_REPLACED_REASON = "oauth client replaced — sign in again";

export function isOAuthClientRejectedCode(value: unknown): value is OAuthClientRejectedCode {
  return (
    typeof value === "string" && (OAUTH_CLIENT_REJECTED_CODES as readonly string[]).includes(value)
  );
}

export function oauthClientRejectedReason(code: OAuthClientRejectedCode): string {
  return `${REASON_PREFIX}${code}`;
}

export function oauthClientRejectedCodeOf(
  reason: string | null | undefined,
): OAuthClientRejectedCode | null {
  if (!reason?.startsWith(REASON_PREFIX)) return null;
  const code = reason.slice(REASON_PREFIX.length);
  return isOAuthClientRejectedCode(code) ? code : null;
}

export function isOAuthClientRejectedReason(reason: string | null | undefined): boolean {
  return oauthClientRejectedCodeOf(reason) !== null;
}
