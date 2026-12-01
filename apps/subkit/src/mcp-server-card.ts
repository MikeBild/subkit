import { z } from "zod";
import { assertHttpsUrl } from "./lib/open-browser.ts";

const Card = z
  .object({
    name: z.string().min(1),
    title: z.string().optional(),
    description: z.string().optional(),
    version: z.string().optional(),
    remotes: z.array(z.object({ type: z.string(), url: z.string() })).optional(),
  })
  .passthrough();

export function publicServerCardUrl(engineUrl: string): URL {
  const profileUrl = new URL(assertHttpsUrl(engineUrl.trim()));
  if (profileUrl.username || profileUrl.password)
    throw new Error("engine URL must not contain credentials for public discovery");
  const endpoint = new URL("/", profileUrl.origin);
  endpoint.pathname = `${profileUrl.pathname.replace(/\/$/, "")}/mcp/server-card`;
  return endpoint;
}

export async function readEngineServerCard(
  engineUrl: string,
  fetchImpl: (url: URL, init: RequestInit) => Promise<Response> = fetch,
) {
  const url = publicServerCardUrl(engineUrl);
  const response = await fetchImpl(url, {
    headers: { accept: "application/json" },
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const reader = response.body?.getReader();
  if (!response.ok || !reader) {
    await reader?.cancel();
    throw new Error(`MCP server card unavailable (HTTP ${response.status})`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024) {
        await reader.cancel();
        throw new Error("MCP server card exceeds 64 KiB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Card.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
}
