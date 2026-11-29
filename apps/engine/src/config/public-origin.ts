import { getConfig } from "./loader.ts";

export function engineUrlFromConfig(): string | undefined {
  try {
    const configured = getConfig().server.public_base_url?.replace(/\/+$/, "");
    return configured && configured.length > 0 ? configured : undefined;
  } catch (error) {
    void error;
    return undefined;
  }
}

export function resolveEngineUrl(req: Request | { url: string }): string | undefined {
  const configured = engineUrlFromConfig();
  if (configured) return configured;
  try {
    const origin = new URL(req.url).origin;
    if (origin && origin !== "null") return origin;
  } catch (error) {
    void error;
  }
  return undefined;
}
