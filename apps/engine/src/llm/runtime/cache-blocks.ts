import { createHash } from "node:crypto";
import { type ModelMessage, pruneMessages } from "ai";
import { countTokens } from "../accounting/index.ts";
import type { EnhancedPrompt, LlmFlow } from "../types.ts";

export const PROMPT_CACHE_TTL = "1h" as const;

export function chatHistoryWithoutTools(messages: ModelMessage[]): ModelMessage[] {
  return pruneMessages({ messages, toolCalls: "all" });
}
type PromptCacheTtl = typeof PROMPT_CACHE_TTL;

export interface CacheBlocks {
  stable: string;
  volatile: string;
  token_counts: {
    stable: number;
    volatile: number;
  };
}

const STABLE_HEAD_MARKERS = ["# Skill:", "## Doc:", "## Knowledge:"];
const VOLATILE_HEAD_MARKERS = ["# User memory", "## Prior failure:"];

export function splitPromptIntoBlocks(prompt: EnhancedPrompt, flow: LlmFlow): CacheBlocks {
  const stableParts: string[] = [];
  const volatileParts: string[] = [];

  if (prompt.system_sections && prompt.system_sections.length > 0) {
    for (const section of prompt.system_sections) {
      if (section.text.length === 0) continue;
      (section.volatile ? volatileParts : stableParts).push(section.text);
    }
  } else {
    for (const section of prompt.system.split("\n\n")) {
      if (section.length === 0) continue;
      const isVolatile = VOLATILE_HEAD_MARKERS.some((m) => section.startsWith(m));
      const isStable =
        !isVolatile &&
        (STABLE_HEAD_MARKERS.some((m) => section.startsWith(m)) || stableParts.length === 0);
      (isStable ? stableParts : volatileParts).push(section);
    }
  }

  void flow;

  const stable = stableParts.join("\n\n");
  const volatile = volatileParts.join("\n\n");
  return {
    stable,
    volatile,
    token_counts: {
      stable: countTokens(stable),
      volatile: countTokens(volatile),
    },
  };
}

interface CacheHintOptions {
  enabled: boolean;
  ttl?: PromptCacheTtl;
}

const PROMPT_CACHE_PROVIDERS: ReadonlySet<string> = new Set([
  "anthropic",
  "vertex",
  "bedrock",
  "gateway",
]);

export function promptCacheSupported(provider: string, modelId: string): boolean {
  return PROMPT_CACHE_PROVIDERS.has(provider) && /claude/i.test(modelId);
}

export const OPENAI_PROMPT_CACHE_BREAKPOINT = { mode: "explicit" } as const;

export function openaiPromptCacheBreakpointSupported(provider: string, modelId: string): boolean {
  if (provider !== "openai") return false;
  const bare = modelId.trim().split(/[:/]/).pop() ?? modelId;
  const version = /^gpt-(\d+)(?:\.(\d+))?/i.exec(bare);
  if (!version) return false;
  const major = Number(version[1]);
  const minor = Number(version[2] ?? 0);
  return major > 5 || (major === 5 && minor >= 6);
}

type SystemMessageCacheOptions = {
  anthropic?: { cacheControl: { type: "ephemeral"; ttl: PromptCacheTtl } };
  openai?: { promptCacheBreakpoint: typeof OPENAI_PROMPT_CACHE_BREAKPOINT };
};

export type CacheSystemMessage = {
  role: "system";
  content: string;
  providerOptions?: SystemMessageCacheOptions;
};

export function toSystemMessages(
  blocks: CacheBlocks,
  opts: CacheHintOptions & { openaiBreakpoint?: boolean },
): CacheSystemMessage[] {
  const out: CacheSystemMessage[] = [];
  if (blocks.stable.length > 0) {
    const head: CacheSystemMessage = { role: "system", content: blocks.stable };
    const providerOptions: SystemMessageCacheOptions = {};
    if (opts.enabled) {
      providerOptions.anthropic = {
        cacheControl: { type: "ephemeral", ttl: opts.ttl ?? PROMPT_CACHE_TTL },
      };
    }
    if (opts.openaiBreakpoint) {
      providerOptions.openai = { promptCacheBreakpoint: OPENAI_PROMPT_CACHE_BREAKPOINT };
    }
    if (providerOptions.anthropic || providerOptions.openai) head.providerOptions = providerOptions;
    out.push(head);
  }
  if (blocks.volatile.length > 0) {
    out.push({ role: "system", content: blocks.volatile });
  }
  return out;
}

function shortHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function stablePrefixHash(blocks: CacheBlocks): string {
  return shortHash(blocks.stable);
}

export function toolPaletteHash(toolNames: readonly string[]): string {
  return shortHash([...toolNames].sort().join("\n"));
}

export function promptCacheKeyFor(tenantId: string, conversationId: string): string {
  return `subkit-conv-${createHash("sha256").update(`${tenantId}:${conversationId}`).digest("hex").slice(0, 32)}`;
}

export function promptCacheKeyForFlow(tenantId: string, flow: LlmFlow): string {
  return `subkit-flow-${createHash("sha256").update(`${tenantId}:${flow}`).digest("hex").slice(0, 32)}`;
}

export function withHistoryCacheBreakpoint(
  messages: ModelMessage[],
  opts: CacheHintOptions,
): ModelMessage[] {
  const last = messages.at(-1);
  if (!opts.enabled || !last) return messages;
  const marked = {
    ...last,
    providerOptions: {
      ...last.providerOptions,
      anthropic: {
        ...last.providerOptions?.anthropic,
        cacheControl: { type: "ephemeral", ttl: opts.ttl ?? PROMPT_CACHE_TTL },
      },
    },
  } as ModelMessage;
  return [...messages.slice(0, -1), marked];
}
