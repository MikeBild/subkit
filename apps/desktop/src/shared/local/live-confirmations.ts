import { LocalConfirmationSchema } from "@shared/device/confirmation.ts";
import { z } from "zod";
import type { LiveDecision, LiveEvent } from "./live-view-model.ts";

export const CONFIRMATION_REQUESTED = "local.confirmation_requested";

const PendingAskSchema = z.object({
  confirmation_id: z.string().min(1),
  conversation_id: z.string().min(1),
  confirmation: LocalConfirmationSchema,
});
export type PendingAsk = z.infer<typeof PendingAskSchema>;

const PendingAsksSchema = z.object({ items: z.array(PendingAskSchema) });

export function requestedDevice(name: string, data: string): string | null {
  if (name !== CONFIRMATION_REQUESTED) return null;
  try {
    const body = JSON.parse(data) as { device_id?: unknown };
    return typeof body.device_id === "string" ? body.device_id : null;
  } catch {
    return null;
  }
}

export function pendingAsks(json: unknown): PendingAsk[] {
  const parsed = PendingAsksSchema.safeParse(json);
  return parsed.success ? parsed.data.items : [];
}

export function confirmationsPath(deviceId: string): string {
  return `/v1/devices/${encodeURIComponent(deviceId)}/confirmations`;
}

export function askedEvent(ask: PendingAsk, at: number): LiveEvent {
  return {
    type: "asked",
    command_id: ask.confirmation.command_id ?? ask.confirmation_id,
    confirmation_id: ask.confirmation_id,
    confirmation: ask.confirmation,
    at,
  };
}

export type ConfirmationSend = (
  method: "GET" | "POST",
  path: string,
  body?: string,
) => Promise<{ status: number; json: unknown }>;

type AskTarget = Pick<PendingAsk, "conversation_id" | "confirmation_id">;

const CardsSchema = z.object({
  cards: z.array(
    z.object({ id: z.string().min(1), tool_call_id: z.string().nullable(), state: z.string() }),
  ),
});

function conversationPath(ask: AskTarget): string {
  return `/v1/conversations/${encodeURIComponent(ask.conversation_id)}`;
}

export function cardOfAsk(json: unknown, ask: AskTarget): string | null {
  const parsed = CardsSchema.safeParse(json);
  if (!parsed.success) return null;
  const own = parsed.data.cards.filter((card) => card.tool_call_id === ask.confirmation_id);
  return (own.find((card) => card.state === "open") ?? own.at(-1))?.id ?? null;
}

export async function answerAsk(
  send: ConfirmationSend,
  ask: AskTarget,
  decision: LiveDecision,
): Promise<{ status: number }> {
  const listed = await send("GET", `${conversationPath(ask)}/cards`);
  const cardId = listed.status < 300 ? cardOfAsk(listed.json, ask) : null;
  if (!cardId) return { status: listed.status < 300 ? 404 : listed.status };
  const acted = await send(
    "POST",
    `${conversationPath(ask)}/cards/${encodeURIComponent(cardId)}/act`,
    JSON.stringify({ action: "answer", output: { confirmed: decision === "confirm" } }),
  );
  return { status: acted.status };
}
