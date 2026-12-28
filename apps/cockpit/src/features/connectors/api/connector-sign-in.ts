import type { components } from "@cli-core/engine-api/openapi";
import { ApiError } from "@/api/client";
import type { Translate, TranslationKey } from "@/lib/i18n";

type SignInRoute = NonNullable<components["schemas"]["Connector"]["sign_in"]>;

export function connectorSignIn(
  record: Readonly<Record<string, unknown>> | null | undefined,
): SignInRoute | null {
  const value = record?.sign_in;
  if (typeof value !== "object" || value === null) return null;
  const { kind, start } = value as Record<string, unknown>;
  if ((kind !== "oauth" && kind !== "mcp") || typeof start !== "string" || !start) return null;
  return { kind, start };
}

const FAILURES: Readonly<Record<string, TranslationKey>> = {
  engine_public_url_missing: "signIn.failed.publicUrl",
  oauth_start_failed: "signIn.failed.service",
  oauth_client_secret_missing: "signIn.failed.clientSecret",
  oauth_client_rejected: "signIn.failed.clientRejected",
  mcp_authorization_failed: "signIn.failed.mcp",
  mcp_registration_failed: "signIn.failed.mcpRegistration",
  mcp_redirect_uri_not_allowed: "signIn.failed.mcpRedirect",
};

export function signInRefusedForClient(failure: unknown): boolean {
  return failure instanceof ApiError && failure.code === "oauth_client_rejected";
}

export function signInFailure(failure: unknown, t: Translate): string {
  if (failure instanceof ApiError) {
    const key =
      failure.code && Object.hasOwn(FAILURES, failure.code) ? FAILURES[failure.code] : undefined;
    if (key) return t(key);
    if (failure.message) return t("signIn.failed.reason", { reason: failure.message });
  }
  return t("connectorCredentials.renewFailed");
}
