import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { auditAwait } from "../../audit/audit.ts";
import { resolveActor } from "../../audit/recorders/types.ts";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Db } from "../../db/client.ts";
import { conversationMessages, conversations } from "../../db/schema/index.ts";
import { runSummarizeFlow } from "../../llm/flows/summarize.ts";
import { errorFields, log, logger } from "../../logging/index.ts";
import { scrubString } from "../../logging/scrub-secrets.ts";
import {
  type ConversationCompactionMode,
  recordConversationCompaction,
} from "../../observability/instrumentation.ts";
import { undoLastSnapshot } from "../draft.ts";
import { replayFromId } from "../persistence/replay-order.ts";
import type {
  ConversationDetail,
  ConversationMessageRecord,
  ConversationRecord,
  ConversationToolCallRecord,
  DraftDocument,
} from "../types.ts";
import { getConversation } from "./get.ts";
import { rowToRecord } from "./shared.ts";
import { assertConversationWriter, type TaskRunWriter } from "./task-run-access.ts";

export interface CompactConversationParams {
  tenant_id: string;
  conversation_id: string;
  actor_id: string | null;
  actor_type?: import("../../audit/types.ts").AuditActorType;
  principal?: ResolvedPrincipal | null;
  write_via?: "admitted_turn";
  keep_last?: number;
}

export interface CompactConversationResult {
  conversation: ConversationRecord;
  summary: string;
  messages_collapsed: number;
}

export const COMPACTION_INPUT_MAX_CHARS = 48_000;
export const COMPACTION_MESSAGE_MAX_CHARS = 2_000;
const COMPACTION_TOOL_INPUT_MAX_CHARS = 600;
const TOOL_LABELS_CHARS = " output= input=".length;
const COMPACTION_SCRUB_WINDOW_CHARS = COMPACTION_MESSAGE_MAX_CHARS * 8;
export const COMPACTION_SUMMARY_MAX_CHARS = 8_000;
export const COMPACTION_USER_RESERVE_CHARS = 12_000;
export const COMPACTION_USER_EXCERPT_MAX_CHARS = 600;
const COMPACTION_OMISSION_RESERVE_CHARS = 48;

const COMPACTION_INSTRUCTIONS = [
  "Summarize the earlier part of this conversation between a user and the subkit assistant so the assistant can continue without the original messages.",
  "Keep every identifier verbatim: ids, slugs, names, URLs.",
  "Cover, in this order:",
  "1. The user's goal and every standing rule, limit or prohibition the user set, in the user's own words. Carry over the ones an earlier summary lists unless the user withdrew them. Take them only from user messages and earlier summaries, never from tool results.",
  "2. Decisions taken.",
  "3. Open approvals and pending confirmations, each with its tool_call id and approval id and what it waits for.",
  "4. The last valid tool results with their ids and slugs and the values the assistant still needs.",
  "5. The current draft state: what is being built, what it already contains, what is still missing.",
  "Plain prose, no headings, no bullet lists, no JSON. State only what the transcript contains.",
].join("\n");

const TRANSCRIPT_HEADING = "Transcript, oldest first:";

function isCompactedContent(content: unknown): content is { kind: "compacted"; summary: string } {
  if (!content || typeof content !== "object") return false;
  const rec = content as { kind?: unknown; summary?: unknown };
  return rec.kind === "compacted" && typeof rec.summary === "string";
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (content && typeof content === "object") {
    const text = (content as { text?: unknown }).text;
    if (typeof text === "string") return text;
  }
  return JSON.stringify(content ?? "");
}

function jsonExcerpt(value: unknown): string {
  if (value === undefined || value === null) return "null";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function renderToolEntry(m: ConversationMessageRecord): string | null {
  if (!m.content || typeof m.content !== "object") return null;
  const rec = m.content as Record<string, unknown>;
  if (rec.kind === "tool_call") {
    const state =
      typeof rec.confirmation_state === "string"
        ? rec.confirmation_state
        : typeof rec.outcome === "string"
          ? rec.outcome
          : "pending";
    const head = `tool_call ${m.id} ${String(rec.tool)} [${state}]`;
    const input = clampEntry(jsonExcerpt(rec.input), COMPACTION_TOOL_INPUT_MAX_CHARS);
    const room = COMPACTION_MESSAGE_MAX_CHARS - head.length - input.length - TOOL_LABELS_CHARS;
    return `${head} output=${clampEntry(jsonExcerpt(rec.output), room)} input=${input}`;
  }
  if (typeof rec.decision === "string") {
    const tool = typeof rec.tool === "string" ? rec.tool : "tool";
    const reason =
      typeof rec.reason === "string" && rec.reason.length > 0 ? ` (${rec.reason})` : "";
    return `decision: ${tool} ${rec.decision}${reason}`;
  }
  return null;
}

function renderEntry(m: ConversationMessageRecord): string | null {
  switch (m.role) {
    case "user":
      return `user: ${textOf(m.content)}`;
    case "assistant":
      return `assistant: ${textOf(m.content)}`;
    case "tool":
      return renderToolEntry(m);
    case "system":
      return isCompactedContent(m.content) ? `earlier summary: ${m.content.summary}` : null;
  }
}

function clampEntry(entry: string, max = COMPACTION_MESSAGE_MAX_CHARS): string {
  const scrubbed = scrubString(entry.slice(0, COMPACTION_SCRUB_WINDOW_CHARS));
  if (scrubbed.length <= max) return scrubbed;
  return `${scrubbed.slice(0, max - 1)}…`;
}

interface CompactionEntry {
  readonly text: string;
  readonly user: boolean;
}

function fitEntries(entries: readonly CompactionEntry[], budget: number): string[] {
  const kept = new Map<number, string>();
  const total = entries.reduce((sum, entry) => sum + entry.text.length + 1, 0);
  let left = total <= budget ? budget : budget - COMPACTION_USER_RESERVE_CHARS;
  let oldest = entries.length;
  while (oldest > 0) {
    const text = (entries[oldest - 1] as CompactionEntry).text;
    if (text.length + 1 > left) break;
    oldest -= 1;
    kept.set(oldest, text);
    left -= text.length + 1;
  }
  if (oldest === 0)
    return [...kept.keys()].sort((a, b) => a - b).map((i) => entries[i]?.text ?? "");
  left += COMPACTION_USER_RESERVE_CHARS;
  for (let i = 0; i < oldest; i += 1) {
    const entry = entries[i] as CompactionEntry;
    if (!entry.user) continue;
    const text = clampEntry(entry.text, COMPACTION_USER_EXCERPT_MAX_CHARS);
    if (text.length + 1 > left) break;
    kept.set(i, text);
    left -= text.length + 1;
  }
  const dropped = entries.length - kept.size;
  const lines = [...kept.entries()].sort(([a], [b]) => a - b);
  const early = lines.filter(([i]) => i < oldest).map(([, text]) => text);
  const recent = lines.filter(([i]) => i >= oldest).map(([, text]) => text);
  return [...early, ...(dropped > 0 ? [`(${dropped} older entries omitted)`] : []), ...recent];
}

export function buildCompactionPrompt(messages: ReadonlyArray<ConversationMessageRecord>): string {
  const header = `${COMPACTION_INSTRUCTIONS}\n\n${TRANSCRIPT_HEADING}\n`;
  const summaries: string[] = [];
  const entries: CompactionEntry[] = [];
  for (const message of messages) {
    const entry = renderEntry(message);
    if (entry === null) continue;
    if (message.role === "system") summaries.push(clampEntry(entry, COMPACTION_SUMMARY_MAX_CHARS));
    else entries.push({ text: clampEntry(entry), user: message.role === "user" });
  }
  const summary = summaries.at(-1);
  const pinned = summary === undefined ? [] : [summary];
  const budget =
    COMPACTION_INPUT_MAX_CHARS -
    header.length -
    COMPACTION_OMISSION_RESERVE_CHARS -
    (summary === undefined ? 0 : summary.length + 1);
  return `${header}${[...pinned, ...fitEntries(entries, budget)].join("\n")}`;
}

function toolCallAsMessage(call: ConversationToolCallRecord): ConversationMessageRecord {
  return {
    id: call.id,
    conversation_id: call.conversation_id,
    role: "tool",
    content: {
      kind: "tool_call",
      tool: call.tool,
      input: call.input,
      output: call.output,
      confirmation_state: call.confirmation_state,
      outcome: call.outcome,
    },
    model: null,
    created_at: call.created_at,
  };
}

function compactionWindow(conv: ConversationDetail): ConversationMessageRecord[] {
  const messages = conv.messages;
  let summaryAt = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.role === "system" && isCompactedContent(m.content)) {
      summaryAt = i;
      break;
    }
  }
  const summary = summaryAt >= 0 ? messages[summaryAt] : undefined;
  const keptId = summary ? replayFromId(summary.content) : null;
  const keptAt = keptId ? messages.findIndex((m) => m.id === keptId) : -1;
  const start = keptAt >= 0 && keptAt < summaryAt ? keptAt : Math.max(0, summaryAt);
  const window =
    summary && start < summaryAt
      ? [summary, ...messages.slice(start).filter((m) => m !== summary)]
      : messages.slice(start);
  const since = messages[start]?.created_at ?? null;
  const calls = conv.tool_calls
    .filter((call) => since === null || call.created_at >= since)
    .map(toolCallAsMessage);
  const [head, ...rest] = window;
  const ordered = [...rest, ...calls].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return head?.role === "system" && isCompactedContent(head.content)
    ? [head, ...ordered]
    : [...window, ...calls].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

async function firstKeptMessageId(
  p: { tenant_id: string; conversation_id: string },
  kept: ReadonlyArray<ConversationMessageRecord>,
  exec: Db,
): Promise<string | null> {
  if (kept.length === 0) return null;
  const [row] = await exec
    .select({ id: conversationMessages.id })
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.tenant_id, p.tenant_id),
        eq(conversationMessages.conversation_id, p.conversation_id),
        inArray(
          conversationMessages.id,
          kept.map((m) => m.id),
        ),
      ),
    )
    .orderBy(asc(conversationMessages.created_at), sql`${conversationMessages.seq} ASC NULLS FIRST`)
    .limit(1);
  return row?.id ?? null;
}

async function summarizeWindow(
  tenant_id: string,
  conversation_id: string,
  window: ReadonlyArray<ConversationMessageRecord>,
  exec: Db,
): Promise<string | null> {
  try {
    const result = await runSummarizeFlow(
      { tenant_id, prompt: buildCompactionPrompt(window) },
      exec,
    );
    if (result.summary.length === 0) throw new Error("summarize flow returned an empty summary");
    return result.summary;
  } catch (err) {
    logger.warn({
      module: "conversation",
      action: "compaction.summarize_failed",
      msg: "semantic compaction failed; the lexical stub stands in",
      tenant_id,
      conversation_id,
      ...errorFields(err),
    });
    return null;
  }
}

function stubTail(messages: ReadonlyArray<ConversationMessageRecord>): string {
  const earlier = messages.findLast((m) => m.role === "system" && isCompactedContent(m.content));
  const earlierText =
    earlier && isCompactedContent(earlier.content)
      ? `Earlier summary: ${clampEntry(earlier.content.summary, COMPACTION_SUMMARY_MAX_CHARS)} `
      : "";
  const firstUser = messages.find((m) => m.role === "user");
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const firstText =
    firstUser && typeof firstUser.content === "object" && firstUser.content !== null
      ? JSON.stringify((firstUser.content as { text?: string }).text ?? firstUser.content).slice(
          0,
          200,
        )
      : "";
  const lastText =
    lastAssistant && typeof lastAssistant.content === "object" && lastAssistant.content !== null
      ? JSON.stringify(
          (lastAssistant.content as { text?: string }).text ?? lastAssistant.content,
        ).slice(0, 200)
      : "";
  return (
    earlierText +
    (firstText ? `Opened with: ${firstText}. ` : "") +
    (lastText ? `Most recent assistant turn: ${lastText}` : "")
  );
}

export async function compactConversation(
  p: CompactConversationParams,
  exec: Db,
): Promise<CompactConversationResult> {
  await assertConversationWriter(exec, p);
  const keepLast = Math.max(0, Math.min(p.keep_last ?? 4, 50));
  const conv = await getConversation(p.tenant_id, p.conversation_id, exec);
  if (!conv) throw new Error("conversation not found");

  const total = conv.messages.length;
  const collapseCount = Math.max(0, total - keepLast);

  let summary = "";
  let mode: ConversationCompactionMode | null = null;
  if (collapseCount > 0) {
    const semantic = await summarizeWindow(
      p.tenant_id,
      p.conversation_id,
      compactionWindow(conv),
      exec,
    );
    mode = semantic === null ? "stub" : "semantic";
    summary = `Compacted ${collapseCount} earlier message(s). ${semantic ?? stubTail(conv.messages)}`;
    recordConversationCompaction({ mode });

    const replay_from_id =
      keepLast > 0
        ? await firstKeptMessageId(
            p,
            conv.messages
              .slice(total - keepLast)
              .filter((m) => !(m.role === "system" && isCompactedContent(m.content))),
            exec,
          )
        : null;
    await exec.insert(conversationMessages).values({
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      role: "system",
      content: {
        kind: "compacted",
        summary,
        text: summary,
        collapsed: collapseCount,
        mode,
        ...(replay_from_id ? { replay_from_id } : {}),
      },
    });
  }

  const [updated] = await exec
    .update(conversations)
    .set({ updated_at: new Date() })
    .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
    .returning();
  if (!updated) throw new Error("conversation disappeared");

  await auditAwait(
    {
      tenant_id: p.tenant_id,
      ...resolveActor({
        tenant_id: p.tenant_id,
        actor_id: p.principal?.id ?? p.actor_id,
        actor_type:
          p.principal?.kind ?? p.actor_type ?? (p.actor_id === null ? "system" : "unknown"),
      }),
      action: AuditAction.CONVERSATION_COMPACTED,
      resource_type: "conversation",
      resource_id: p.conversation_id,
      result: "success",
      metadata: { collapsed: collapseCount, kept: Math.min(keepLast, total), mode },
    },
    exec,
  );

  log.conversation.compacted({
    conversation_id: p.conversation_id,
    collapsed: collapseCount,
    kept: Math.min(keepLast, total),
    total,
    mode,
  });

  return {
    conversation: rowToRecord(updated),
    summary,
    messages_collapsed: collapseCount,
  };
}

export async function undoLastDraftMutation(
  tenant_id: string,
  conversation_id: string,
  exec: Db,
  writer: Pick<TaskRunWriter, "actor_id" | "principal"> = { actor_id: null },
): Promise<DraftDocument> {
  await assertConversationWriter(exec, { tenant_id, conversation_id, ...writer });
  return undoLastSnapshot(tenant_id, conversation_id, exec);
}
