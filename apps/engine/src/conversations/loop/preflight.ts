import type { ModelMessage } from "ai";
import {
  actorFields,
  checkAndDecrement,
  contextCapFor,
  countModelMessagesTokens,
} from "../../llm/accounting/index.ts";
import { LlmContextTooLarge, LlmSpendLimitReached } from "../../llm/errors.ts";
import { chatHistoryWithoutTools } from "../../llm/index.ts";
import { omitKnowledgeInHistory } from "../../llm/runtime/context-assembler/knowledge-in-history.ts";
import { recordConversationBudgetReport } from "../../llm/runtime/conversation-budget-report.ts";
import { logger } from "../../logging/index.ts";
import { recordLlmSpendLimitReached } from "../../observability/instrumentation.ts";
import { timePhase, timePhaseAsync } from "../../observability/runtime-telemetry.ts";
import { knowledgeInHistory } from "../core/knowledge-in-history.ts";
import { turnTokenEstimate } from "../core/loop.ts";
import { compactConversation } from "../service/compact.ts";
import { exampleDestinationGuidance } from "./destination-guidance.ts";
import { appendVolatileSystemContext, conversationMessages, recordFailedUsage } from "./shared.ts";
import type { AssembledPrompt, TurnBase } from "./types.ts";

export interface TurnPreflight {
  /** The turn prompt for the history that is sent: knowledge already in it is not preloaded. */
  prompt: AssembledPrompt;
  messages: ModelMessage[];
  estimatedPromptTokens: number;
  contextCap: number;
  needsDestinationAnswer: boolean;
}

async function reserveBudget(
  base: TurnBase,
  estimated: number,
  estimatedPromptTokens: number,
): Promise<void> {
  const { p, seedModel } = base;
  const actor = actorFields(p.principal);
  try {
    const verdict = await checkAndDecrement(p.tenant_id, estimated, p.db);
    if (!verdict.ok) {
      throw new LlmSpendLimitReached(undefined, {
        used: verdict.used,
        projected_tokens: verdict.projected_tokens,
        ...(verdict.spend ?? {}),
      });
    }
  } catch (err) {
    if (err instanceof LlmSpendLimitReached) {
      await recordFailedUsage(p, actor, {
        model: seedModel,
        prompt_tokens: estimatedPromptTokens,
        result: "quota_exhausted",
        error: "llm_spend_limit_reached",
      });
      recordLlmSpendLimitReached({ tenant_id: p.tenant_id });
    }
    throw err;
  }
}

export async function preflightTurn(
  base: TurnBase,
  prompt: AssembledPrompt,
): Promise<TurnPreflight> {
  const { p, route, seedModel, budget } = base;
  const history = async () => {
    const messages = await conversationMessages(p);
    return base.textOnly ? chatHistoryWithoutTools(messages) : messages;
  };
  let messages = await timePhaseAsync("converse.build_model_messages", history);
  const destination = exampleDestinationGuidance(base.ingestedUserMessage, messages);
  if (!base.textOnly && destination !== null) {
    appendVolatileSystemContext(
      prompt,
      "The latest input contains a known example destination. If supplied for delivery, ask the user which real destination should replace it. In the question, name the example email address or hostname that needs replacing; omit credentials and URL paths. Use the question card before service discovery, draft or preview. Keep the other supplied inputs. Examples given for documentation or explanation need no correction.",
    );
  }
  const forHistory = (sent: ModelMessage[]) =>
    omitKnowledgeInHistory(prompt, knowledgeInHistory(sent));
  let turnPrompt = forHistory(messages);
  let messageTokens = timePhase("converse.count_message_tokens", () =>
    countModelMessagesTokens(messages),
  );
  let { estimatedPromptTokens, estimated } = turnTokenEstimate(
    turnPrompt.token_counts.total,
    messageTokens,
    budget,
  );

  const contextCap = route.targets ? route.context_cap : contextCapFor(seedModel);
  recordConversationBudgetReport(p.tenant_id, p.conversation_id, {
    cap_tokens: Math.min(route.context_cap, contextCap),
    total_tokens: turnPrompt.token_counts.total,
    dropped_sections: turnPrompt.dropped_sections,
    assembled_at: new Date().toISOString(),
  });
  if (estimatedPromptTokens > contextCap) {
    const compaction = await compactConversation(
      {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        actor_id: p.actor_id,
        ...(p.principal !== undefined ? { principal: p.principal } : {}),
        write_via: "admitted_turn",
      },
      p.db,
    );
    if (compaction.messages_collapsed > 0) {
      messages = await history();
      turnPrompt = forHistory(messages);
      messageTokens = countModelMessagesTokens(messages);
      const before = estimatedPromptTokens;
      ({ estimatedPromptTokens, estimated } = turnTokenEstimate(
        turnPrompt.token_counts.total,
        messageTokens,
        budget,
      ));
      logger.warn({
        module: "conversation",
        action: "preflight.context_auto_compacted",
        msg: "assembled prompt exceeded the context cap; auto-compacted the conversation and retried",
        conversation_id: p.conversation_id,
        tenant_id: p.tenant_id,
        model: seedModel,
        messages_collapsed: compaction.messages_collapsed,
        estimated_prompt_tokens_before: before,
        estimated_prompt_tokens_after: estimatedPromptTokens,
        context_cap: contextCap,
      });
    }
    if (estimatedPromptTokens > contextCap) {
      logger.warn({
        module: "conversation",
        action: "preflight.context_too_large",
        msg: "rejecting turn before provider call — assembled prompt exceeds context cap even after compaction",
        conversation_id: p.conversation_id,
        tenant_id: p.tenant_id,
        model: seedModel,
        estimated_prompt_tokens: estimatedPromptTokens,
        context_cap: contextCap,
        message_tokens: messageTokens,
        prompt_breakdown: turnPrompt.token_counts,
        compacted: compaction.messages_collapsed > 0,
      });
      throw new LlmContextTooLarge("llm_context_too_large", {
        estimated_prompt_tokens: estimatedPromptTokens,
        context_cap: contextCap,
        message_tokens: messageTokens,
        prompt_total: turnPrompt.token_counts.total,
        model: seedModel,
        remediation: "compact_or_resume",
      });
    }
  }

  if (!route.funded_trial) await reserveBudget(base, estimated, estimatedPromptTokens);
  return {
    prompt: turnPrompt,
    messages,
    estimatedPromptTokens,
    contextCap,
    needsDestinationAnswer: destination === "submitted_destination",
  };
}
