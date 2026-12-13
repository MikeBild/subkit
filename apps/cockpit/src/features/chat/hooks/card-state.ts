import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { ApiError } from "@/api/transport";
import { type ActResult, actOnCard, listCards, resumeCards, type StreamEvent } from "../api/cards";
import {
  type ActRequest,
  type CardFlow,
  type CardId,
  canAct,
  cardIdForElicitation,
  EMPTY_CARD_FLOW,
  isCardBusy,
  reduceCardFlow,
  type ServerCard,
} from "../model/card-flow";

export const cardKeys = {
  all: (conversationId: string) => ["conversation-cards", conversationId] as const,
};

export type CardActOutcome = ActResult | { readonly kind: "ignored" };

export interface CardActOptions {
  readonly typed?: string;
  readonly onEvent?: (event: StreamEvent) => void;
}

async function loadCards(conversationId: string): Promise<ServerCard[]> {
  try {
    return await resumeCards(conversationId);
  } catch {
    return listCards(conversationId);
  }
}

export function useCardState(conversationId: string | null) {
  const queryClient = useQueryClient();
  const [flow, dispatch] = useReducer(reduceCardFlow, EMPTY_CARD_FLOW);
  const flowRef = useRef<CardFlow>(flow);
  flowRef.current = flow;
  const cards = useQuery({
    queryKey: cardKeys.all(conversationId ?? ""),
    enabled: conversationId !== null,
    retry: false,
    queryFn: () => loadCards(conversationId ?? ""),
  });
  const seen = useRef(conversationId);
  useEffect(() => {
    if (seen.current !== conversationId) {
      seen.current = conversationId;
      dispatch({ type: "reset" });
    }
    if (cards.data) dispatch({ type: "received", cards: cards.data });
  }, [conversationId, cards.data]);

  const received = useCallback((card: ServerCard) => {
    dispatch({ type: "received", cards: [card] });
  }, []);

  const act = useCallback(
    async (
      cardId: CardId,
      request: ActRequest,
      options: CardActOptions = {},
    ): Promise<CardActOutcome> => {
      if (!conversationId) return { kind: "ignored" };
      const known = flowRef.current.cards[cardId];
      if (known && !canAct(known)) return { kind: "ignored" };
      if (known)
        dispatch({
          type: "act",
          cardId,
          request,
          ...(options.typed ? { typed: options.typed } : {}),
        });
      try {
        const result = await actOnCard(conversationId, cardId, request, options.onEvent);
        switch (result.kind) {
          case "settled":
            if (result.card) dispatch({ type: "settled", card: result.card });
            break;
          case "replayed":
            dispatch({ type: "settled", card: result.card });
            break;
          case "refused":
            dispatch({ type: "refused", cardId, code: result.code, card: result.card });
            break;
        }
        return result;
      } catch (error) {
        if (error instanceof ApiError && error.code)
          dispatch({ type: "refused", cardId, code: error.code, card: null });
        else dispatch({ type: "failed", cardId });
        throw error;
      } finally {
        void queryClient.invalidateQueries({ queryKey: cardKeys.all(conversationId) });
      }
    },
    [conversationId, queryClient],
  );

  const typed = useCallback((cardId: CardId, text: string) => {
    dispatch({ type: "typed", cardId, text, at: new Date().toISOString() });
  }, []);

  const typedElicitation = useCallback((elicitationId: string, text: string) => {
    const cardId = cardIdForElicitation(flowRef.current, elicitationId);
    if (cardId) dispatch({ type: "typed", cardId, text, at: new Date().toISOString() });
  }, []);

  const busy = useCallback((cardId: string) => isCardBusy(flow.cards[cardId]), [flow]);
  const entries = useMemo(() => Object.values(flow.cards), [flow]);
  return { flow, entries, act, busy, received, typed, typedElicitation, refresh: cards.refetch };
}

export type CardState = ReturnType<typeof useCardState>;
