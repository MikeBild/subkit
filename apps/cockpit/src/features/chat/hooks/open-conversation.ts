import { useQuery } from "@tanstack/react-query";
import { listOwnConversationsAboutWorkflow } from "@/api/client";
import { useOptionalSession } from "@/app/session-context";
import { type ChatEntry, chatEntry, openConversationFor } from "../model/resume-chat";

export function useOpenConversationFor(
  workflowId: string | null | undefined,
  enabled = true,
  awaiting = false,
): string | null {
  const session = useOptionalSession();
  const lookup = enabled && Boolean(workflowId) && Boolean(session);
  const query = useQuery({
    queryKey: ["conversations", "open", workflowId],
    queryFn: () => listOwnConversationsAboutWorkflow(workflowId ?? ""),
    enabled: lookup,
  });
  if (!lookup || !workflowId || !session) return null;
  return (
    openConversationFor(query.data?.items ?? [], {
      workflowId,
      userId: session.principal.id,
      awaiting,
    })?.id ?? null
  );
}

export function useChatEntry(
  workflowId: string | null | undefined,
  newChatHref: string,
  enabled = true,
): ChatEntry {
  return chatEntry(useOpenConversationFor(workflowId, enabled), newChatHref);
}
