import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  finalRunLinkUrl,
  interpretConfirmDecision,
  listElicitationsForConversation,
} from "../../conversations/public/elicitation.ts";
import type { Db } from "../../db/index.ts";
import { logger } from "../../logging/index.ts";
import type { HandleConversationToolResult } from "./conversations.ts";

export async function finalRunLinkReply(
  db: Db,
  principal: ResolvedPrincipal,
  p: { tool: string; conversation_id: string; elicitation_id?: string; output?: unknown },
): Promise<HandleConversationToolResult | null> {
  if (p.elicitation_id && interpretConfirmDecision(p.output) === "declined") return null;
  const open = await listElicitationsForConversation(principal.tenant_id, p.conversation_id, db);
  const card = open.find(
    (question) =>
      question.status === "pending" &&
      (!p.elicitation_id || question.id === p.elicitation_id) &&
      finalRunLinkUrl(question.input) !== null,
  );
  const approval_url = card ? finalRunLinkUrl(card.input) : null;
  if (!card || !approval_url) return null;
  logger.info({
    module: "mcp",
    action: "mcp.conversation.final_run_link_returned",
    msg: "the final-run card is confirmed only on its card in SubKit; the tool returned its link and wrote nothing",
    tool: p.tool,
    tenant_id: principal.tenant_id,
    conversation_id: p.conversation_id,
    elicitation_id: card.id,
  });
  return {
    isError: false,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          status: "final_run_link",
          conversation_id: p.conversation_id,
          elicitation_id: card.id,
          approval_url,
          human_line: {
            de: FINAL_RUN_CARD_COPY.de.linkLine,
            en: FINAL_RUN_CARD_COPY.en.linkLine,
          },
          message:
            "Nothing was saved, turned on or run. This workflow's one final run is confirmed by the person on its card in SubKit. Give the user approval_url with the human_line in their language. Do not answer this card through conversation_respond_elicitation and do not treat a yes in the chat as the confirmation.",
          next_best_actions: ["conversation_get"],
        }),
      },
    ],
  };
}
