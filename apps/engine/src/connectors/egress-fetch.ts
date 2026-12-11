import {
  allowsDirectEgress,
  EgressBlockedError,
  type EgressGuardContext,
  type EgressLookup,
  grantedLocalTarget,
  resolveAllowedEgressAddresses,
  resolveEgressGuardMode,
  resolveTenantEgressContext,
} from "./egress-guard.ts";
import { type LocalMcpScope, localTlsOptions } from "./local-egress.ts";
import { fetchPinnedOrigin } from "./pinned-fetch.ts";

function rethrowWithDockerDestination(
  error: unknown,
  target: URL,
  context: EgressGuardContext,
): never {
  if (
    error instanceof Error &&
    "code" in error &&
    error.code === "ECONNREFUSED" &&
    target.hostname === "host.docker.internal" &&
    grantedLocalTarget(target, context)
  ) {
    // Keep the transport error and classification, exposing only the configured destination.
    const port = target.port || (target.protocol === "https:" ? "443" : "80");
    error.message = `connect ECONNREFUSED ${target.hostname}:${port}`;
  }
  throw error;
}

function withLocalTls(target: URL, init: RequestInit, context: EgressGuardContext): RequestInit {
  if (context.local_mcp_granted !== true) return init;
  const tls = localTlsOptions(target, context.local_mcp);
  return tls ? ({ ...init, tls } as RequestInit) : init;
}

export function guardedFetch(context: EgressGuardContext, fetchImpl: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (input instanceof Request) {
        const resolved = await resolveTenantEgressContext(context);
        if (resolveEgressGuardMode(resolved) === "permissive") {
          if (allowsDirectEgress(resolved)) {
            return fetchImpl(input, withLocalTls(new URL(input.url), init ?? {}, resolved));
          }
          const request = new Request(input, init);
          return fetchWithEgressGuard(
            request.url,
            {
              method: request.method,
              headers: request.headers,
              body: request.body,
              cache: request.cache,
              signal: request.signal,
              redirect: request.redirect,
            },
            resolved,
            { fetchImpl },
          );
        }
        throw new EgressBlockedError("unsupported_request_input", new URL(input.url).hostname);
      }
      return fetchWithEgressGuard(input, init ?? {}, context, { fetchImpl });
    },
    { preconnect: () => {} },
  );
}

export async function fetchWithEgressGuard(
  url: URL | string,
  init: RequestInit,
  context: EgressGuardContext,
  dependencies: {
    fetchImpl: typeof fetch;
    lookupImpl?: EgressLookup;
    tls?: { ca?: string; cert?: string; key?: string };
    proxy_url?: string;
    proxy_scope?: LocalMcpScope;
  },
): Promise<Response> {
  context = await resolveTenantEgressContext(context);
  if (allowsDirectEgress(context)) {
    return dependencies
      .fetchImpl(url, withLocalTls(new URL(url), init, context))
      .catch((error: unknown) => rethrowWithDockerDestination(error, new URL(url), context));
  }
  let target = new URL(url);
  let pinnedProxy: string | null = null;
  if (dependencies.proxy_url) {
    const proxy = new URL(dependencies.proxy_url);
    if (!["http:", "https:"].includes(proxy.protocol) || proxy.username || proxy.password)
      throw new EgressBlockedError("proxy_invalid", proxy.hostname);
    const proxyContext = await resolveTenantEgressContext({
      mode: "strict",
      ...(context.tenant_id ? { tenant_id: context.tenant_id, exec: context.exec } : {}),
      ...(dependencies.proxy_scope ? { local_mcp: dependencies.proxy_scope } : {}),
    });
    const proxyAddresses = await resolveAllowedEgressAddresses(proxy, proxyContext, dependencies);
    const peer = proxyAddresses.find((candidate) => candidate.family === 4) ?? proxyAddresses[0];
    if (!peer) throw new EgressBlockedError("dns_resolution_failed", proxy.hostname);
    proxy.hostname = peer.family === 6 ? `[${peer.address}]` : peer.address;
    if (proxy.protocol === "https:" && dependencies.tls)
      throw new EgressBlockedError("proxy_tls_context_unsupported", proxy.hostname);
    pinnedProxy = proxy.href;
  }
  const request = { ...init };
  for (let hop = 0; hop <= 10; hop++) {
    if (!["https:", "http:"].includes(target.protocol)) {
      throw new EgressBlockedError("unsupported_protocol", target.hostname);
    }
    if (target.username || target.password) {
      throw new EgressBlockedError("url_credentials_blocked", target.hostname);
    }
    const addresses = await resolveAllowedEgressAddresses(target, context, dependencies);
    const address = addresses.find((candidate) => candidate.family === 4) ?? addresses[0];
    if (!address) throw new EgressBlockedError("dns_resolution_failed", target.hostname);
    request.signal?.throwIfAborted();
    const response = await fetchPinnedOrigin(
      target,
      address,
      request,
      dependencies.fetchImpl,
      dependencies.tls ??
        (context.local_mcp_granted === true ? localTlsOptions(target, context.local_mcp) : null),
      pinnedProxy,
    ).catch((error: unknown) => {
      if (pinnedProxy) throw error;
      return rethrowWithDockerDestination(error, target, context);
    });
    if (![301, 302, 303, 307, 308].includes(response.status) || init.redirect === "manual") {
      return response;
    }
    const location = response.headers.get("location");
    if (!location) return response;
    await response.body?.cancel();
    if (init.redirect === "error")
      throw new EgressBlockedError("redirect_blocked", target.hostname);
    if (hop === 10) throw new EgressBlockedError("redirect_limit", target.hostname);
    const next = new URL(location, target);
    if (target.protocol === "https:" && next.protocol !== "https:") {
      throw new EgressBlockedError("redirect_downgrade", next.hostname);
    }
    if (next.origin !== target.origin) request.headers = {};
    const method = (request.method ?? "GET").toUpperCase();
    if (
      (response.status === 303 && method !== "HEAD") ||
      ([301, 302].includes(response.status) && method === "POST")
    ) {
      request.method = "GET";
      delete request.body;
      const headers = new Headers(request.headers);
      for (const name of [
        "content-type",
        "content-length",
        "content-encoding",
        "transfer-encoding",
      ]) {
        headers.delete(name);
      }
      request.headers = headers;
    } else if (request.body instanceof ReadableStream) {
      throw new EgressBlockedError("redirect_body_not_replayable", next.hostname);
    }
    if (next.origin !== target.origin && request.body != null) {
      throw new EgressBlockedError("redirect_cross_origin_body", next.hostname);
    }
    target = next;
  }
  throw new EgressBlockedError("redirect_limit", target.hostname);
}
