import { type KnowledgeRef, knowledgeRef } from "./grounding.ts";

const KNOWLEDGE_TOOLS: ReadonlySet<string> = new Set(["search_knowledge", "read_knowledge"]);
const TEXT_FIELDS = ["snippet", "content"] as const;
const OMITTED_STUB = "[omitted:";

type JsonRecord = Record<string, unknown>;

export interface HistoryMessage {
  readonly role: string;
  readonly content: unknown;
}

interface ToolResultPart {
  readonly type: "tool-result";
  readonly toolName: string;
  readonly output: { readonly type: string; readonly value?: unknown };
}

function isToolResult(part: unknown): part is ToolResultPart {
  return (
    isRecord(part) &&
    part.type === "tool-result" &&
    typeof part.toolName === "string" &&
    isRecord(part.output) &&
    typeof part.output.type === "string"
  );
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function intactEntryRef(entry: JsonRecord): KnowledgeRef | null {
  const { id, fingerprint } = entry;
  if (typeof id !== "string" || typeof fingerprint !== "string") return null;
  if (!TEXT_FIELDS.some((field) => typeof entry[field] === "string")) return null;
  const cut = Object.values(entry).some(
    (value) => typeof value === "string" && value.startsWith(OMITTED_STUB),
  );
  return cut ? null : knowledgeRef({ id, fingerprint });
}

function collect(value: unknown, into: Set<KnowledgeRef>): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, into);
    return;
  }
  if (!isRecord(value)) return;
  const ref = intactEntryRef(value);
  if (ref) {
    into.add(ref);
    return;
  }
  for (const child of Object.values(value)) collect(child, into);
}

export function knowledgeInHistory(messages: readonly HistoryMessage[]): ReadonlySet<KnowledgeRef> {
  const refs = new Set<KnowledgeRef>();
  for (const message of messages) {
    if (message.role !== "tool" || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (!isToolResult(part) || !KNOWLEDGE_TOOLS.has(part.toolName)) continue;
      if (part.output.type === "json") collect(part.output.value, refs);
    }
  }
  return refs;
}
