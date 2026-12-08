import type { HistoryEntry } from "@ui/lib/input-history";
import type { UiMessage } from "@/api/client";
import { type ChatForm, isSecretField } from "./form";
import { textFromPart } from "./labels";
import { isRunContinuation } from "./task-run";

const STORAGE_PREFIX = "subkit.chat.history:";

export function historyStorageKey(tenantId: string, principalId: string): string {
  return `${STORAGE_PREFIX}${tenantId}:${principalId}`;
}

function carriesDecision(part: unknown): boolean {
  return typeof part === "object" && part !== null && "decision" in part;
}

export function sentEntries(
  messages: readonly Pick<UiMessage, "role" | "parts" | "created_at" | "origin">[],
  ownerId: string | null,
  principalId: string,
): HistoryEntry[] {
  if (ownerId !== principalId) return [];
  return [...messages].reverse().flatMap((message) => {
    if (message.role !== "user" || isRunContinuation(message)) return [];
    if (message.parts.some(carriesDecision)) return [];
    const text = message.parts.map(textFromPart).filter(Boolean).join("\n").trim();
    if (!text) return [];
    const at = Date.parse(message.created_at);
    return [{ text, at: Number.isFinite(at) ? at : 0 }];
  });
}

export function historyPaused(form: Pick<ChatForm, "fields"> | null): boolean {
  return form?.fields.some(isSecretField) ?? false;
}
