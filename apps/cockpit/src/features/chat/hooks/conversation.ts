import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { type Conversation, getConversation, OWN_CONVERSATIONS } from "@/api/client";
import { useInfiniteList } from "@/lib/use-infinite-list";
import { retryConversationRead } from "../api/load-failure";
import { conversationRefreshInterval } from "../model/approval";
import { useCardState } from "./card-state";

export const HIDDEN_PRESENCE_LIMIT = 50;

export function useConversationList(showHidden: boolean, search = "") {
  const q = search.trim();
  const list = useInfiniteList<Conversation>(
    "/v1/conversations",
    { ...OWN_CONVERSATIONS, ...(showHidden ? { hidden: "only" } : {}), ...(q ? { q } : {}) },
    { queryKey: ["conversations", "infinite", showHidden ? "hidden" : "visible", q] },
  );
  const hidden = useQuery({
    queryKey: ["conversations", "hidden-presence"],
    queryFn: () =>
      apiCall("get", "/v1/conversations", {
        query: { ...OWN_CONVERSATIONS, hidden: "only", limit: HIDDEN_PRESENCE_LIMIT },
      }),
    retry: retryConversationRead,
  });
  return { list, hidden };
}

export function useConversation(activeId: string | null) {
  const detail = useQuery({
    queryKey: ["conversation", activeId],
    queryFn: () => getConversation(activeId ?? ""),
    enabled: Boolean(activeId),
    retry: retryConversationRead,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => conversationRefreshInterval(query.state.data),
  });
  const cards = useCardState(activeId);
  return { detail, cards, messages: detail.data?.messages ?? [] };
}
