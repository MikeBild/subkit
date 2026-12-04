import type { Context } from "hono";
import {
  createMcpOAuthProvider,
  DESKTOP_LOGIN_CONFIRM_PATH,
  localSignInMethods,
} from "../../../auth/index.ts";
import { getConfig, isBrowserLoginProvider } from "../../../config/index.ts";
import { logger } from "../../../logging/index.ts";
import type { AppEnv } from "../../openapi.ts";
import {
  planSignIn,
  type SignInPlan,
  type SignInPurpose,
  shownClientName,
  signInPurpose,
} from "./sign-in-options.ts";

async function clientName(c: Context<AppEnv>, clientId: string): Promise<string | null> {
  try {
    const client = await createMcpOAuthProvider({ db: c.get("db"), config: getConfig() }).getClient(
      clientId,
    );
    return shownClientName(client?.client_name);
  } catch (error) {
    logger.warn({
      module: "auth",
      action: "sign_in.client_lookup_failed",
      msg: "sign-in page could not resolve the OAuth client name",
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

async function resolvePurpose(
  c: Context<AppEnv>,
  redirectTo: unknown,
  installationId: string | undefined,
): Promise<SignInPurpose> {
  const purpose = signInPurpose({
    redirectTo: typeof redirectTo === "string" ? redirectTo : null,
    installationId,
    publicBaseUrl: getConfig().server.public_base_url,
    desktopConfirmPath: DESKTOP_LOGIN_CONFIRM_PATH,
  });
  if (purpose.kind !== "mcp_client") return purpose;
  return {
    kind: "mcp_client",
    clientName: c.get("db") ? await clientName(c, purpose.clientId) : null,
  };
}

export async function signInPlan(
  c: Context<AppEnv>,
  redirectTo: string,
  installationId: string | undefined,
): Promise<SignInPlan> {
  const config = getConfig();
  const db = c.get("db");
  const providers = config.auth.providers.filter(isBrowserLoginProvider).map((provider) => ({
    id: provider.id,
    protocol: provider.protocol,
    label: provider.label,
  }));
  return planSignIn({
    providers,
    local: db ? await localSignInMethods(db) : null,
    hosted: config.auth.hosted.enabled,
    purpose: await resolvePurpose(c, redirectTo, installationId),
  });
}
