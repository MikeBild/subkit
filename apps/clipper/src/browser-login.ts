import { CLIPPER_RESOURCE_PATH, CLIPPER_SCOPE } from "../../../packages/shared/src/clipper-auth.ts";
import { apiUrl, type SettingsStorage } from "./clipper.ts";

export interface ClipperSession {
  engineUrl: string;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface BrowserLogin {
  getRedirectURL(path: string): string;
  launchWebAuthFlow(details: { url: string; interactive: true }): Promise<string | undefined>;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function post(engine: string, path: string, body: URLSearchParams | string) {
  const response = await fetch(apiUrl(engine, path), {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    body,
    headers: typeof body === "string" ? { "content-type": "application/json" } : {},
  });
  if (!response.ok) throw new Error(`OAuth request failed (HTTP ${response.status})`);
  return response;
}

async function exchange(
  engineUrl: string,
  clientId: string,
  params: Record<string, string>,
): Promise<ClipperSession> {
  const response = await post(
    engineUrl,
    "/v1/oauth/token",
    new URLSearchParams({ client_id: clientId, ...params }),
  );
  const body = await response.json();
  if (
    typeof body.access_token !== "string" ||
    !body.access_token ||
    typeof body.refresh_token !== "string" ||
    !body.refresh_token ||
    body.token_type?.toLowerCase() !== "bearer" ||
    body.scope !== CLIPPER_SCOPE ||
    !Number.isSafeInteger(body.expires_in) ||
    body.expires_in <= 0
  )
    throw new Error("Invalid OAuth token response");
  return {
    engineUrl,
    clientId,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
}

export async function browserLogin(
  engineUrl: string,
  identity: BrowserLogin,
  storage: SettingsStorage,
): Promise<ClipperSession> {
  const redirectUri = identity.getRedirectURL("subkit");
  const metadata = await fetch(apiUrl(engineUrl, "/.well-known/oauth-authorization-server"), {
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
  });
  if (!metadata.ok) throw new Error("OAuth sign-in unavailable");
  const config = await metadata.json();
  if (
    config.issuer !== engineUrl ||
    !config.scopes_supported?.includes(CLIPPER_SCOPE) ||
    !config.code_challenge_methods_supported?.includes("S256")
  )
    throw new Error("Clipper sign-in unavailable on this engine");
  const registration = (await storage.local.get("oauthClient")).oauthClient as
    | { engineUrl?: string; clientId?: string; redirectUri?: string }
    | undefined;
  let clientId =
    registration?.engineUrl === engineUrl && registration.redirectUri === redirectUri
      ? registration.clientId
      : undefined;
  if (!clientId) {
    const response = await post(
      engineUrl,
      "/v1/oauth/register",
      JSON.stringify({
        redirect_uris: [redirectUri],
        client_name: "SubKit Web Clipper",
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        scope: CLIPPER_SCOPE,
        software_id: "subkit-clipper",
      }),
    );
    const body = await response.json();
    if (
      typeof body.client_id !== "string" ||
      !body.client_id ||
      !body.redirect_uris?.includes(redirectUri) ||
      body.scope !== CLIPPER_SCOPE
    )
      throw new Error("Invalid OAuth client registration");
    clientId = body.client_id as string;
    await storage.local.set({ oauthClient: { engineUrl, clientId, redirectUri } });
  }
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const authorize = new URL(apiUrl(engineUrl, "/v1/oauth/authorize"));
  authorize.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    state,
    scope: CLIPPER_SCOPE,
    resource: apiUrl(engineUrl, CLIPPER_RESOURCE_PATH),
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  const result = await identity.launchWebAuthFlow({ url: authorize.href, interactive: true });
  if (!result) throw new Error("Sign-in cancelled");
  const callback = new URL(result);
  const params = new URLSearchParams(callback.search);
  callback.search = "";
  const code = params.get("code");
  if (
    callback.href !== redirectUri ||
    params.getAll("state").length !== 1 ||
    params.get("state") !== state ||
    params.has("error") ||
    params.getAll("code").length !== 1 ||
    !code
  )
    throw new Error("Invalid sign-in callback");
  return exchange(engineUrl, clientId, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  });
}

export function refreshSession(session: ClipperSession): Promise<ClipperSession> {
  return exchange(session.engineUrl, session.clientId, {
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
  });
}

export async function revokeSession(session: ClipperSession): Promise<void> {
  await post(
    session.engineUrl,
    "/v1/oauth/revoke",
    new URLSearchParams({ token: session.refreshToken, client_id: session.clientId }),
  );
}
