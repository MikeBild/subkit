import { describe, expect, test } from "bun:test";
import {
  isOAuthClientRejectedReason,
  OAUTH_CLIENT_REPLACED_REASON,
  OAUTH_REFRESH_TOKEN_REJECTED_REASON,
  oauthClientRejectedCodeOf,
  oauthClientRejectedReason,
} from "./oauth-client-rejection.ts";

describe("oauth client rejection reason", () => {
  test("round-trips every known client code", () => {
    for (const code of ["deleted_client", "invalid_client", "unauthorized_client"] as const) {
      const reason = oauthClientRejectedReason(code);
      expect(oauthClientRejectedCodeOf(reason)).toBe(code);
      expect(isOAuthClientRejectedReason(reason)).toBe(true);
    }
  });

  test("an unknown code after the prefix is not a rejected client", () => {
    expect(oauthClientRejectedCodeOf("oauth2_client_rejected:invalid_grant")).toBeNull();
    expect(oauthClientRejectedCodeOf("oauth2_client_rejected:deleted_client extra")).toBeNull();
  });

  test("other reasons are not a rejected client", () => {
    expect(isOAuthClientRejectedReason(OAUTH_REFRESH_TOKEN_REJECTED_REASON)).toBe(false);
    expect(isOAuthClientRejectedReason(OAUTH_CLIENT_REPLACED_REASON)).toBe(false);
    expect(isOAuthClientRejectedReason(null)).toBe(false);
    expect(isOAuthClientRejectedReason(undefined)).toBe(false);
  });
});
