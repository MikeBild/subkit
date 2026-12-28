import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/transport";
import { translate } from "@/lib/i18n";
import { signInFailure, signInRefusedForClient } from "./connector-sign-in";

describe("bug #1746: a sign-in refused because the provider rejects the OAuth client", () => {
  const refusal = new ApiError(
    409,
    { code: "oauth_client_rejected", message: "the provider no longer accepts this OAuth client" },
    "t-1",
  );

  test("tells the person to enter new client credentials, in both languages", () => {
    for (const locale of ["en", "de"] as const) {
      const text = signInFailure(refusal, (key, values) => translate(locale, key, values));
      expect(text).toBe(translate(locale, "signIn.failed.clientRejected"));
      expect(text).not.toMatch(/deleted_client|invalid_client|unauthorized_client|oauth/i);
    }
    expect(translate("en", "signIn.failed.clientRejected")).toContain("client");
  });

  test("is told apart from every other sign-in failure", () => {
    expect(signInRefusedForClient(refusal)).toBe(true);
    expect(
      signInRefusedForClient(new ApiError(502, { code: "oauth_start_failed", message: "x" }, null)),
    ).toBe(false);
    expect(signInRefusedForClient(new Error("network"))).toBe(false);
  });
});
