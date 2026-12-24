import {
  HANDOVER_CARD_KIND,
  HANDOVER_CHOICES,
  type HandoverCard,
  handoverCardOf,
} from "@shared/device/handover-card.ts";
import type { ChoiceAnswer, ConversationDetail } from "@/api/client";
import { runMarker } from "./task-run";

export type { ChoiceAnswer };

export interface ChatChoice {
  id: string;
  toolCallId: string;
  question: string;
  options: { value: string; label: string; description?: string }[];
  expiresAt: string;
  multiple: boolean;
  min: number;
  max: number;
  handover?: ChatHandover;
}

export interface ChatHandover extends HandoverCard {
  askedAt: string | null;
  limited: boolean;
}

const CHOICE_TOOLS = new Set(["ask_user_choice", "ask_user_multi"]);
const QUESTION_TOOLS = new Set([
  ...CHOICE_TOOLS,
  "ask_user_text",
  "ask_user_form",
  "ask_user_confirm",
]);

export function isQuestionTool(toolName: string): boolean {
  return QUESTION_TOOLS.has(toolName);
}

export function canSendMany(choice: Pick<ChatChoice, "min" | "max">, picked: number): boolean {
  return picked >= Math.max(1, choice.min) && picked <= choice.max;
}

type Pending = NonNullable<NonNullable<ConversationDetail["resume_summary"]>["pending_approval"]>;

function handoverChoice(
  detail: ConversationDetail | undefined,
  pending: Pending,
): ChatChoice | null {
  if (pending.prompt?.kind !== HANDOVER_CARD_KIND || !pending.tool_call_id) return null;
  const card = handoverCardOf(pending.prompt);
  if (!card) return null;
  const asked = detail?.tool_calls.find((item) => item.id === pending.tool_call_id);
  return {
    id: pending.id,
    toolCallId: pending.tool_call_id,
    question: card.reason,
    options: HANDOVER_CHOICES.map((value) => ({ value, label: value })),
    expiresAt: pending.expires_at,
    multiple: false,
    min: 0,
    max: 1,
    handover: {
      ...card,
      askedAt: asked?.created_at ?? null,
      limited: runMarker(detail?.draft) !== null,
    },
  };
}

export function chatChoice(detail: ConversationDetail | undefined): ChatChoice | null {
  const pending = detail?.resume_summary?.pending_approval;
  const tool = pending?.tool_name;
  if (!pending || !tool || !CHOICE_TOOLS.has(tool) || !pending.tool_call_id) return null;
  const handover = handoverChoice(detail, pending);
  if (handover) return handover;
  const call = detail?.tool_calls.find(
    (item) => item.id === pending.tool_call_id && item.tool === tool,
  );
  const input = call?.input as
    | (Partial<Omit<ChatChoice, "min" | "max">> & { min?: unknown; max?: unknown })
    | undefined;
  if (!input || typeof input.question !== "string" || !input.question.trim()) return null;
  if (!Array.isArray(input.options) || input.options.length < 2) return null;
  if (
    !input.options.every(
      (option) =>
        option &&
        typeof option.value === "string" &&
        option.value.trim() &&
        typeof option.label === "string" &&
        option.label.trim() &&
        (option.description === undefined || typeof option.description === "string"),
    )
  )
    return null;
  if (new Set(input.options.map((option) => option.value)).size !== input.options.length)
    return null;
  return {
    id: pending.id,
    toolCallId: pending.tool_call_id,
    question: input.question,
    options: input.options,
    expiresAt: pending.expires_at,
    multiple: tool === "ask_user_multi",
    min: typeof input.min === "number" ? input.min : 0,
    max: typeof input.max === "number" ? input.max : input.options.length,
  };
}
