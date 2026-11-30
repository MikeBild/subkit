import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { getResponse, HttpResponse, http, type RequestHandler } from "msw";
import { getTestNow } from "../test-helpers/determinism/clock.ts";
import {
  DiscoveryDocSchema,
  fetchDiscovery,
  flushDiscoveryCache,
  isCached,
} from "./oidc-discovery.ts";

let issuer: string;
let server: ReturnType<typeof Bun.serve>;
const DISCOVERY_PATH = "/.well-known/openid-configuration";

function makeDiscoveryBody(overrides: Record<string, unknown> = {}) {
  return {
    issuer: issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    ...overrides,
  };
}

const handlers: RequestHandler[] = [];
beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const response = await getResponse(handlers, request);
      return response ?? new Response(null, { status: 404 });
    },
  });
  issuer = server.url.origin;
});

afterEach(() => {
  handlers.length = 0;
  flushDiscoveryCache();
});

afterAll(() => {
  server.stop(true);
});

describe("DiscoveryDocSchema", () => {
  test("parses a minimal valid document", () => {
    const result = DiscoveryDocSchema.safeParse({ issuer: "https://id.example.com" });
    expect(result.success).toBe(true);
  });

  test("parses a full document with jwks_uri", () => {
    const result = DiscoveryDocSchema.safeParse({
      issuer: "https://id.example.com",
      jwks_uri: "https://id.example.com/jwks",
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.jwks_uri).toBe("https://id.example.com/jwks");
  });

  test("rejects missing issuer", () => {
    const result = DiscoveryDocSchema.safeParse({ jwks_uri: "https://id.example.com/jwks" });
    expect(result.success).toBe(false);
  });

  test("rejects jwks_uri that is not a URL", () => {
    const result = DiscoveryDocSchema.safeParse({
      issuer: "https://id.example.com",
      jwks_uri: "not-a-url",
    });
    expect(result.success).toBe(false);
  });
});

describe("fetchDiscovery — happy path", () => {
  test("fetches and Zod-parses the discovery doc", async () => {
    handlers.push(
      http.get(`${issuer}${DISCOVERY_PATH}`, () => HttpResponse.json(makeDiscoveryBody())),
    );

    const doc = await fetchDiscovery(new URL(issuer));
    expect(doc.issuer).toBe(issuer);
    expect(doc.jwks_uri).toBe(`${issuer}/jwks`);
  });

  test("returns a doc missing jwks_uri when the server omits it", async () => {
    const body = makeDiscoveryBody();
    // biome-ignore lint/suspicious/noExplicitAny: removing key from test fixture
    delete (body as any).jwks_uri;
    handlers.push(http.get(`${issuer}${DISCOVERY_PATH}`, () => HttpResponse.json(body)));

    const doc = await fetchDiscovery(new URL(issuer));
    expect(doc.jwks_uri).toBeUndefined();
  });
});

describe("fetchDiscovery — per-issuer caching", () => {
  test("caches the result so a second call skips the network", async () => {
    let hitCount = 0;
    handlers.push(
      http.get(`${issuer}${DISCOVERY_PATH}`, () => {
        hitCount += 1;
        return HttpResponse.json(makeDiscoveryBody());
      }),
    );

    const first = await fetchDiscovery(new URL(issuer));
    const second = await fetchDiscovery(new URL(issuer));
    expect(hitCount).toBe(1);
    expect(second).toEqual(first);
  });

  test("isCached returns true immediately after a successful fetch", async () => {
    handlers.push(
      http.get(`${issuer}${DISCOVERY_PATH}`, () => HttpResponse.json(makeDiscoveryBody())),
    );
    expect(isCached(issuer)).toBe(false);
    await fetchDiscovery(new URL(issuer));
    expect(isCached(issuer)).toBe(true);
  });

  test("cache evicts when nowMs advances past CACHE_TTL_MS", async () => {
    handlers.push(
      http.get(`${issuer}${DISCOVERY_PATH}`, () => HttpResponse.json(makeDiscoveryBody())),
    );
    const TTL_MS = 5 * 60 * 1_000;
    const staleNow = getTestNow() - TTL_MS - 1;
    await fetchDiscovery(new URL(issuer), { nowMs: staleNow });

    const freshNow = getTestNow();
    expect(isCached(issuer, freshNow)).toBe(false);
  });

  test("flushDiscoveryCache clears all entries", async () => {
    handlers.push(
      http.get(`${issuer}${DISCOVERY_PATH}`, () => HttpResponse.json(makeDiscoveryBody())),
    );
    await fetchDiscovery(new URL(issuer));
    expect(isCached(issuer)).toBe(true);
    flushDiscoveryCache();
    expect(isCached(issuer)).toBe(false);
  });
});

describe("fetchDiscovery — network errors / backoff gates", () => {
  test("throws on a 429 response", async () => {
    handlers.push(
      http.get(
        `${issuer}${DISCOVERY_PATH}`,
        () => new HttpResponse(null, { status: 429, statusText: "Too Many Requests" }),
      ),
    );
    await expect(fetchDiscovery(new URL(issuer))).rejects.toThrow();
  });

  test("throws on a 500 response", async () => {
    handlers.push(
      http.get(
        `${issuer}${DISCOVERY_PATH}`,
        () => new HttpResponse(null, { status: 500, statusText: "Internal Server Error" }),
      ),
    );
    await expect(fetchDiscovery(new URL(issuer))).rejects.toThrow();
  });

  test("throws on a network-level connection error", async () => {
    const unreachable = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    const url = unreachable.url;
    await unreachable.stop(true);
    await expect(fetchDiscovery(url)).rejects.toThrow();
  });
});
