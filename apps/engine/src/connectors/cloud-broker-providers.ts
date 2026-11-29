import type { Config } from "../config/index.ts";
import { type BrokerProviderSlug, brokerProviderSlugs } from "./broker.ts";

export interface CloudBrokerProvider {
  authorizationUrl(input: { provider: BrokerProviderSlug; state: string }): Promise<string>;
  exchangeCode(input: {
    provider: BrokerProviderSlug;
    code: string;
  }): Promise<Record<string, unknown>>;
  refreshToken?(input: {
    provider: BrokerProviderSlug;
    refresh_token: string;
  }): Promise<Record<string, unknown>>;
}

export type CloudBrokerProviders = Partial<Record<BrokerProviderSlug, CloudBrokerProvider>>;

type ProviderConfig = NonNullable<
  Config["connectors"]["cloud_broker"]["providers"][BrokerProviderSlug]
>;

function provider(
  config: ProviderConfig,
  client_secret: string,
  callbackUrl: string,
): CloudBrokerProvider {
  return {
    async authorizationUrl({ state }) {
      const url = new URL(config.authorization_url);
      url.searchParams.set("client_id", config.client_id);
      url.searchParams.set("redirect_uri", callbackUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("state", state);
      if (config.scopes) url.searchParams.set("scope", config.scopes);
      return url.toString();
    },
    async exchangeCode({ code }) {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.client_id,
        client_secret,
        code,
        redirect_uri: callbackUrl,
      });
      const response = await fetch(config.token_url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("cloud broker OAuth code exchange failed");
      const value = (await response.json()) as Record<string, unknown>;
      if (typeof value.access_token !== "string" || !value.access_token)
        throw new Error("cloud broker OAuth provider returned no access token");
      return value;
    },
    async refreshToken({ refresh_token }) {
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: config.client_id,
        client_secret,
        refresh_token,
      });
      const response = await fetch(config.token_url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("cloud broker OAuth refresh failed");
      const value = (await response.json()) as Record<string, unknown>;
      if (typeof value.access_token !== "string" || !value.access_token)
        throw new Error("cloud broker OAuth provider returned no access token");
      return value;
    },
  };
}

export function configuredCloudBrokerProviders(config: Config): CloudBrokerProviders | null {
  if (!config.auth.hosted.enabled || !config.connectors.cloud_broker.enabled) return null;
  let callbackUrl: string;
  try {
    const base = new URL(config.server.public_base_url);
    if (base.protocol !== "https:") return null;
    callbackUrl = new URL("/v1/cloud-broker/oauth/callback", base).toString();
  } catch {
    return null;
  }
  const providers: CloudBrokerProviders = {};
  for (const id of brokerProviderSlugs) {
    const settings = config.connectors.cloud_broker.providers[id];
    const client_secret = config.connectors.cloud_broker.provider_secrets[id];
    if (settings && client_secret) providers[id] = provider(settings, client_secret, callbackUrl);
  }
  return Object.keys(providers).length ? providers : null;
}
