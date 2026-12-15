import type { ResolvedPrincipal } from "../../auth/types.ts";
import {
  conversationByCorrelationKey,
  openConversationsForWorkflow,
} from "../../conversations/public/tool-contract.ts";
import type { Db } from "../../db/client.ts";
import {
  type CorrelationRequest,
  openConversationHint,
  resumeCorrelated,
} from "./conversation-correlation.ts";

interface ToolResult {
  isError: boolean;
  content: Array<{ type: "text"; text: string }>;
}

export function correlatedStart<T extends ToolResult>(p: {
  db: Db;
  principal: ResolvedPrincipal;
  key: string | null;
  requested: CorrelationRequest;
  append: (conversation_id: string) => Promise<T>;
}) {
  const find = async () =>
    p.key
      ? conversationByCorrelationKey(p.db, {
          tenant_id: p.principal.tenant_id,
          owner_id: p.principal.id,
          correlation_key: p.key,
        })
      : null;
  return {
    async resumeIfKnown(): Promise<T | ToolResult | null> {
      const existing = await find();
      if (!existing || !p.key) return null;
      return resumeCorrelated({
        existing,
        key: p.key,
        requested: p.requested,
        append: () => p.append(existing.conversation_id),
      });
    },
    async related(createdId: string) {
      if (!p.requested.workflow_id) return null;
      return openConversationHint(
        await openConversationsForWorkflow(p.db, {
          tenant_id: p.principal.tenant_id,
          owner_id: p.principal.id,
          workflow_id: p.requested.workflow_id,
        }),
        createdId,
      );
    },
  };
}
