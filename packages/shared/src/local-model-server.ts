import { z } from "zod";

export const ConnectionModelId = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);

export const LocalModelDiscovery = z.object({
  servers: z.array(z.object({ origin: z.url(), model: z.string(), models: z.array(z.string()) })),
});
export type DiscoveredModelServer = z.infer<typeof LocalModelDiscovery>["servers"][number];

export const LOCAL_MODEL_SERVER_KEY = "local-model-server";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isDesktopOpenAiBaseUrl(value: string): boolean {
  if (value === "") return true;
  if (!value.endsWith("/v1")) return false;
  const origin = value.slice(0, -3);
  return loopbackModelOrigin(origin) === origin;
}

export function loopbackModelOrigin(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return LOOPBACK_HOSTS.has(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}
