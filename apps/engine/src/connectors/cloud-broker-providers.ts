import type { Config } from "../config/index.ts";
import { type BrokerProviderSlug, brokerProviderSlugs } from "./broker.ts";

import { getDriverFetch } from "./drivers/fetch-seam.ts";
import { getBuiltinTemplate } from "./templates.ts";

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
  id: BrokerProviderSlug,
  config: ProviderConfig,
  client_secret: string,
  callbackUrl: string,
): CloudBrokerProvider | undefined {
  const catalog = getBuiltinTemplate(id)?.oauth;
  if (!catalog?.authorization_endpoint || !catalog.token_endpoint) return;
  const endpoints = [catalog.token_endpoint];
  if (id === "hubspot") endpoints.push("https://api.hubapi.com/oauth/2026-03/token");
  const tokenEndpoint = endpoints.find((url) => url === config.token_url);
  if (!tokenEndpoint || config.authorization_url !== catalog.authorization_endpoint) return;

  const requestToken = async (grant: Record<string, string>) => {
    const headers = new Headers({ accept: "application/json" });
    let body: string | URLSearchParams;
    if (id === "notion") {
      headers.set(
        "authorization",
        `Basic ${Buffer.from(`${config.client_id}:${client_secret}`).toString("base64")}`,
      );
      headers.set("content-type", "application/json");
      body = JSON.stringify(grant);
    } else {
      headers.set("content-type", "application/x-www-form-urlencoded");
      body = new URLSearchParams({ ...grant, client_id: config.client_id, client_secret });
    }
    const response = await getDriverFetch()(tokenEndpoint, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Cloud broker token request failed");
    const value = (await response.json()) as Record<string, unknown>;
    if (typeof value.access_token !== "string" || !value.access_token)
      throw new Error("Cloud broker provider returned no access token");
    return value;
  };

  const authorizationEndpoint = catalog.authorization_endpoint;
  return {
    async authorizationUrl({ state }) {
      const url = new URL(authorizationEndpoint);
      url.searchParams.set("client_id", config.client_id);
      url.searchParams.set("redirect_uri", callbackUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("state", state);
      if (config.scopes) url.searchParams.set("scope", config.scopes);
      return url.toString();
    },
    exchangeCode({ code }) {
      return requestToken({ grant_type: "authorization_code", code, redirect_uri: callbackUrl });
    },
    refreshToken({ refresh_token }) {
      return requestToken({ grant_type: "refresh_token", refresh_token });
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
    if (settings && client_secret) {
      const configured = provider(id, settings, client_secret, callbackUrl);
      if (configured) providers[id] = configured;
    }
  }
  return Object.keys(providers).length ? providers : null;
}
