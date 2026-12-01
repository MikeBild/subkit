import type { Transport } from "@modelcontextprotocol/client";
import type { McpClientLike, NegotiatedServerCapabilities } from "./pool.ts";

export const SYNC_CLIENT_CAPABILITIES = {
  extensions: {
    "io.modelcontextprotocol/files": { upload: { inline: true, maxInlineBytes: 5 * 1024 * 1024 } },
    "io.modelcontextprotocol/skills": {},
    "io.modelcontextprotocol/events": {},
  },
} as const;

export const CLIENT_CAPABILITIES = {
  extensions: {
    ...SYNC_CLIENT_CAPABILITIES.extensions,
    "io.modelcontextprotocol/tasks": {},
  },
} as const;

export function captureNegotiatedProtocolVersion(transport: Transport): () => string | null {
  let negotiated: string | null = null;
  const original = transport.setProtocolVersion?.bind(transport);
  transport.setProtocolVersion = (version: string) => {
    negotiated = version;
    original?.(version);
  };
  return () => negotiated;
}

export function negotiatedCapabilities(client: McpClientLike): NegotiatedServerCapabilities | null {
  const declared = client.getServerCapabilities?.();
  if (!declared) return null;
  return {
    tools: declared.tools != null,
    resources: declared.resources != null,
    prompts: declared.prompts != null,
    files:
      (declared.extensions as Record<string, unknown> | undefined)?.[
        "io.modelcontextprotocol/files"
      ] != null,
    skills:
      (declared.extensions as Record<string, unknown> | undefined)?.[
        "io.modelcontextprotocol/skills"
      ] != null,
    tasks:
      (declared.extensions as Record<string, unknown> | undefined)?.[
        "io.modelcontextprotocol/tasks"
      ] != null,
  };
}
