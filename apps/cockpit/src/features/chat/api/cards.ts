import { createSseParser } from "@shared/sse.ts";
import { tenantContextHeaders } from "@/api/tenant-context";
import { ApiError, apiRequest, csrfHeaders, failure } from "@/api/transport";
import { cockpitApiHref } from "@/app/installation-context";
import { type ActRequest, parseServerCard, type ServerCard } from "../model/card-flow";

export type StreamEvent = { type: string; [key: string]: unknown };

export type ActResult =
  | { readonly kind: "settled"; readonly card: ServerCard | null }
  | { readonly kind: "replayed"; readonly card: ServerCard }
  | { readonly kind: "refused"; readonly code: string; readonly card: ServerCard | null };

const conversationPath = (conversationId: string) =>
  `/v1/conversations/${encodeURIComponent(conversationId)}`;

export function cardFromEvent(event: StreamEvent): ServerCard | null {
  if (event.type === "data_part" && event.data_type === "card")
    return parseServerCard(event.payload);
  if (event.type === "data-card") return parseServerCard(event.data);
  return null;
}

export async function listCards(conversationId: string): Promise<ServerCard[]> {
  const body = await apiRequest<{ cards?: unknown }>(`${conversationPath(conversationId)}/cards`);
  const cards = Array.isArray(body.cards) ? body.cards : [];
  return cards.flatMap((card) => {
    const parsed = parseServerCard(card);
    return parsed ? [parsed] : [];
  });
}

export function cardsFromUiMessageStream(text: string): ServerCard[] {
  const parse = createSseParser();
  const cards = new Map<string, ServerCard>();
  for (const frame of parse(`${text}\n\n`)) {
    if (!frame.data || frame.data === "[DONE]") continue;
    let chunk: unknown;
    try {
      chunk = JSON.parse(frame.data);
    } catch {
      continue;
    }
    if (!chunk || typeof chunk !== "object") continue;
    const card = cardFromEvent(chunk as StreamEvent);
    if (card) cards.set(card.id, card);
  }
  return [...cards.values()];
}

function headers(accept: string): Headers {
  const result = new Headers({
    accept,
    "content-type": "application/json",
    "x-subkit-client": "cockpit",
  });
  for (const [key, value] of Object.entries(csrfHeaders())) result.set(key, value);
  for (const [key, value] of Object.entries(tenantContextHeaders())) result.set(key, value);
  return result;
}

export async function resumeCards(conversationId: string): Promise<ServerCard[]> {
  const response = await fetch(
    cockpitApiHref(`${conversationPath(conversationId)}/stream?format=ui-message`),
    { credentials: "same-origin", headers: headers("text/event-stream") },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw failure(response.status, body, response.headers.get("x-trace-id"));
  }
  return cardsFromUiMessageStream(await response.text());
}

function refusalOf(status: number, body: unknown): ActResult | null {
  if (status !== 409 || !body || typeof body !== "object") return null;
  const record = body as { code?: unknown; details?: { card?: unknown } };
  return {
    kind: "refused",
    code: typeof record.code === "string" ? record.code : "card_refused",
    card: parseServerCard(record.details?.card),
  };
}

export async function actOnCard(
  conversationId: string,
  cardId: string,
  request: ActRequest,
  onEvent?: (event: StreamEvent) => void,
): Promise<ActResult> {
  const response = await fetch(
    cockpitApiHref(`${conversationPath(conversationId)}/cards/${encodeURIComponent(cardId)}/act`),
    {
      method: "POST",
      credentials: "same-origin",
      headers: headers("text/event-stream"),
      body: JSON.stringify(request),
    },
  );
  const traceId = response.headers.get("x-trace-id");
  const sse = response.headers.get("content-type")?.includes("text/event-stream") ?? false;
  if (!response.ok || !sse || !response.body) {
    const body: unknown = await response.json().catch(() => null);
    const refused = refusalOf(response.status, body);
    if (refused) return refused;
    if (!response.ok) throw failure(response.status, body, traceId);
    const card = parseServerCard((body as { card?: unknown } | null)?.card);
    if (!card) throw new ApiError(500, { message: "The card answer had no card." }, traceId);
    return { kind: "replayed", card };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parse = createSseParser();
  let card: ServerCard | null = null;
  let outcome = false;
  while (true) {
    const { done, value } = await reader.read();
    for (const frame of parse(decoder.decode(value, { stream: !done }))) {
      if (!frame.data) continue;
      const event = JSON.parse(frame.data) as StreamEvent;
      if (frame.event === "error") throw new ApiError(500, event, traceId);
      if (frame.event === "outcome") {
        outcome = true;
        continue;
      }
      card = cardFromEvent(event) ?? card;
      onEvent?.(event);
    }
    if (done) break;
  }
  if (outcome) return { kind: "settled", card };
  if (card?.state === "fulfilled") return { kind: "replayed", card };
  return card
    ? { kind: "refused", code: refusedCode(card), card }
    : { kind: "settled", card: null };
}

function refusedCode(card: ServerCard): string {
  switch (card.state) {
    case "superseded":
      return "card_superseded";
    case "expired":
      return "card_expired";
    case "cancelled":
      return "card_cancelled";
    case "fulfilled":
      return "card_already_answered";
    case "open":
      return "card_busy";
  }
}
