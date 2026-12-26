import { handoverCardOf } from "@shared/device/handover-card.ts";
import { typedReply } from "@shared/typed-reply.ts";
import { and, eq } from "drizzle-orm";
import { auditAwait } from "../../audit/audit.ts";
import { resolveActor } from "../../audit/recorders/types.ts";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Db } from "../../db/client.ts";
import { hostedQuotaError } from "../../db/hosted-quota-errors.ts";
import { conversations } from "../../db/schema/index.ts";
import { retryTransient } from "../../db/transient.ts";
import { log } from "../../logging/index.ts";
import { findSecretSpans, scrubString } from "../../logging/scrub-secrets.ts";
import { resolveAttachmentSlugsInText } from "../attachments.ts";
import { clearDeniedIntentOnNewMessage } from "../declined-intent.ts";
import { withholdPaymentData } from "../payment-data-guard.ts";
import { captureDraftCredentialFromChatText } from "../persistence/auto-persist/credential-cache.ts";
import { ANSWERED_IN_CHAT } from "../persistence/handover.ts";
import { appendMessage } from "../persistence/index.ts";
import type { ConversationReference } from "../references.ts";
import type { ConversationMessageOrigin } from "../task-run-continuation.ts";
import { assertConversationAvailable } from "../turns.ts";
import type { ConversationRecord } from "../types.ts";
import { getConversation } from "./get.ts";
import { PendingElicitationBlockedError } from "./shared.ts";
import { assertConversationWriter } from "./task-run-access.ts";

export interface AppendMessageParams {
  turn_id?: string | undefined;
  tenant_id: string;
  conversation_id: string;
  actor_id: string | null;
  principal?: ResolvedPrincipal | null;
  write_via?: "chat_thread";
  message: string;
  references?: ConversationReference[] | null;
  memory?: string | null;
  origin?: ConversationMessageOrigin;
}

export interface AppendMessageResult {
  conversation: ConversationRecord;
  message: string;
  message_id: string;
  references: ConversationReference[] | null;
  user_memory: string | null;
}

export async function appendUserMessage(
  p: AppendMessageParams,
  exec: Db,
): Promise<AppendMessageResult> {
  await assertConversationAvailable(exec, p.tenant_id, p.conversation_id, p.turn_id);
  const conv = await getConversation(p.tenant_id, p.conversation_id, exec);
  if (!conv) throw new Error("conversation not found");
  await assertConversationWriter(exec, p);
  {
    const { listElicitationsForConversation, resolveElicitationAndReactivate } = await import(
      "../elicitations.ts"
    );
    const open = (
      await listElicitationsForConversation(p.tenant_id, p.conversation_id, exec)
    ).filter((elicitation) => elicitation.status === "pending");
    const pending = open.length === 1 ? open[0] : undefined;
    const reply = pending ? typedReply(pending, p.message) : null;
    if (pending && reply && reply.kind !== "message") {
      throw new PendingElicitationBlockedError(
        {
          id: pending.id,
          tool_name: pending.tool_name,
          summary: pending.summary,
          tool_call_id: pending.tool_call_id,
          input: pending.input,
        },
        reply.kind === "answer" ? reply.output : null,
      );
    }
    if (pending && !p.origin && handoverCardOf(pending.input) !== null) {
      await resolveElicitationAndReactivate(
        {
          tenant_id: p.tenant_id,
          conversation_id: p.conversation_id,
          id: pending.id,
          output: null,
          decided_by: p.actor_id ? { id: p.actor_id, kind: p.principal?.kind ?? "user" } : null,
          status: "cancelled",
          reason: ANSWERED_IN_CHAT,
        },
        exec,
      );
    }
  }
  log.conversation.appended({
    conversation_id: p.conversation_id,
    tenant_id: p.tenant_id,
    actor_id: p.actor_id,
    message_length: p.message.length,
    memory_included: typeof p.memory === "string",
  });
  let effectiveMemory: string | null = null;
  if (typeof p.memory === "string") {
    await exec
      .update(conversations)
      .set({ memory: p.memory, updated_at: new Date() })
      .where(
        and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)),
      );
    effectiveMemory = p.memory;
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        ...resolveActor({
          tenant_id: p.tenant_id,
          actor_id: p.principal?.id ?? p.actor_id,
          actor_type: p.principal?.kind ?? (p.actor_id === null ? "system" : "unknown"),
        }),
        action: AuditAction.CONVERSATION_MEMORY_INJECTED,
        resource_type: "conversation",
        resource_id: p.conversation_id,
        result: "success",
        metadata: { bytes: p.memory.length },
      },
      exec,
    );
  } else {
    const [row] = await exec
      .select({ memory: conversations.memory })
      .from(conversations)
      .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
      .limit(1);
    effectiveMemory = row?.memory ?? null;
  }

  const rewrite = await resolveAttachmentSlugsInText(p.message, {
    db: exec,
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    ...(p.principal !== undefined ? { principal: p.principal } : {}),
  });

  let persistedText = withholdPaymentData(rewrite.text).text;
  if (findSecretSpans(persistedText).length > 0) {
    const draftConnector = conv.draft?.connector ?? null;
    const authType = draftConnector?.auth_type ?? null;
    let capturedMode: string | null = null;
    if (draftConnector && authType != null && authType !== "none") {
      const capture = await captureDraftCredentialFromChatText({
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        rawText: persistedText,
        connector: draftConnector,
        db: exec,
      });
      if (capture.captured && capture.mode) capturedMode = capture.mode;
    }
    persistedText = scrubString(persistedText);
    if (capturedMode) {
      persistedText += ` [secret captured: cached as draft credential (mode=${capturedMode}) — do not re-collect; probe directly]`;
    }
  }

  const references = p.references && p.references.length > 0 ? p.references : null;
  const messageId = await retryTransient(
    () =>
      exec.transaction((tx) =>
        appendMessage(tx, p.tenant_id, p.conversation_id, "user", {
          text: persistedText,
          ...(references ? { references } : {}),
          ...(p.origin ? { origin: p.origin } : {}),
        }),
      ),
    {
      label: "conversation_message_hosted_quota",
      shouldRetry: (error) => hostedQuotaError(error)?.code === "40001",
    },
  );
  await clearDeniedIntentOnNewMessage({
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    draft: conv.draft,
    message: p.message,
    db: exec,
  });

  return {
    conversation: conv.conversation,
    message: persistedText,
    message_id: messageId,
    references,
    user_memory: effectiveMemory,
  };
}
