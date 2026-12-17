import type { MiddlewareHandler } from "hono";
import { logger } from "../../logging/index.ts";
import type { AppEnv } from "../openapi.ts";

interface Bucket {
  tokens: number;
  last: number;
}

const DEFAULT_MAX = 100;
const DEFAULT_ASSET_MAX = 1_000;
const DEFAULT_WINDOW_MS = 60_000;
const PRUNE_INTERVAL_MS = 60_000;

interface BudgetOptions {
  max?: number;
  windowMs?: number;
}

interface RateLimitOptions extends BudgetOptions {
  /** Separate budget for anonymous reads of public Cockpit bundle assets. */
  assets?: BudgetOptions;
}

type Admission = { kind: "admitted" } | { kind: "rejected"; retryAfterSeconds: number };

/**
 * Cold Cockpit loads request every hashed bundle file at once (page modules plus the
 * installation worker's shell precache). Those reads get their own bounded budget so
 * they cannot starve, or be starved by, the anonymous page and API budget.
 */
const COCKPIT_BUNDLE_ASSET = /^\/cockpit\/assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export function cockpitBundleAssetRead(method: string, path: string): boolean {
  return (method === "GET" || method === "HEAD") && COCKPIT_BUNDLE_ASSET.test(path);
}

function ipBudget(opts: BudgetOptions, defaultMax: number): (ip: string, now: number) => Admission {
  const max = opts.max ?? defaultMax;
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const buckets = new Map<string, Bucket>();
  let lastPrune = Date.now();

  return (ip, now) => {
    if (now - lastPrune > PRUNE_INTERVAL_MS) {
      for (const [key, bucket] of buckets) {
        if (now - bucket.last > windowMs) {
          buckets.delete(key);
        }
      }
      lastPrune = now;
    }

    const bucket = buckets.get(ip);
    if (bucket) {
      const elapsed = now - bucket.last;
      const refill = Math.floor((elapsed / windowMs) * max);
      bucket.tokens = Math.min(max, bucket.tokens + refill);
      bucket.last = now;

      if (bucket.tokens <= 0) {
        return { kind: "rejected", retryAfterSeconds: Math.ceil(windowMs / 1000) };
      }
      bucket.tokens--;
    } else {
      buckets.set(ip, { tokens: max - 1, last: now });
    }
    return { kind: "admitted" };
  };
}

export function rateLimitMiddleware(opts: RateLimitOptions = {}): MiddlewareHandler<AppEnv> {
  const general = ipBudget(opts, DEFAULT_MAX);
  const assets = ipBudget(opts.assets ?? {}, DEFAULT_ASSET_MAX);

  return async (c, next): Promise<undefined | Response> => {
    if (c.get("principal")) {
      await next();
      return undefined;
    }

    const ip = c.get("client_ip") ?? "unknown";
    const assetRead = cockpitBundleAssetRead(c.req.method, c.req.path);
    const admission = (assetRead ? assets : general)(ip, Date.now());

    if (admission.kind === "rejected") {
      logger.warn({
        module: "http",
        action: "rate_limit_exceeded",
        msg: `rate limit exceeded for ${ip}`,
        ip,
        budget: assetRead ? "cockpit_assets" : "anonymous",
      });
      c.header("Retry-After", String(admission.retryAfterSeconds));
      return c.json({ code: "rate_limit_exceeded", message: "too many requests" }, 429);
    }

    await next();
    return undefined;
  };
}
