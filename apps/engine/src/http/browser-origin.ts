import type { Context } from "hono";
import { getConfig } from "../config/index.ts";
import type { AppEnv } from "./openapi.ts";

function publicOrigin(): string | null {
  try {
    return new URL(getConfig().server.public_base_url).origin;
  } catch {
    return null;
  }
}

export function crossOriginBrowserRequest(c: Context<AppEnv>): boolean {
  const site = c.req.header("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return true;
  const origin = c.req.header("origin");
  if (!origin) return false;
  return origin !== new URL(c.req.url).origin && origin !== publicOrigin();
}
