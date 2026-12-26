import { z } from "zod";
import { type CardView, currentCard } from "../conversations/public/elicitation.ts";
import type { Db } from "../db/index.ts";
import { errorFields, logger } from "../logging/index.ts";
import { recordChatDelivery } from "../observability/index.ts";
import { ChatPlatformZodEnum } from "./api.ts";
import type { ChannelGateway, ChannelTarget } from "./gateway.ts";
import { sendTracked } from "./outbound.ts";
import { rememberCardMessage } from "./persistence/card-messages.ts";

const FAILED_SEND_RETRY_MS = 5_000;

export const ChatReplySchema = z.object({
  platform: ChatPlatformZodEnum,
  target: z.object({
    tenant_id: z.string().min(1),
    workspace_id: z.string().min(1),
    channel_id: z.string().min(1),
    thread_id: z.string().optional(),
  }),
  content: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string() }),
    z.object({
      kind: z.literal("card"),
      conversation_id: z.string().min(1),
      card_id: z.string().min(1),
    }),
  ]),
});
export type ChatReply = z.infer<typeof ChatReplySchema>;

export const ChatReplyJobSchema = z.object({
  tenant_id: z.string().min(1),
  reply: ChatReplySchema,
});
export type ChatReplyJob = z.infer<typeof ChatReplyJobSchema>;

export type EnqueueChatReply = (job: ChatReplyJob, delay_ms: number) => Promise<void>;

interface ReplyDeps {
  readonly adapter: ChannelGateway;
  readonly enqueueReply?: EnqueueChatReply;
}

export async function deferChatReply(
  deps: ReplyDeps,
  p: Omit<ChatReply, "platform"> & { tenant_id: string; platform: string },
  cause: unknown,
  delay_ms = FAILED_SEND_RETRY_MS,
): Promise<void> {
  const reply = ChatReplySchema.safeParse(p);
  if (!deps.enqueueReply || !reply.success) throw cause;
  await deps.enqueueReply({ tenant_id: p.tenant_id, reply: reply.data }, delay_ms);
  logger.warn({
    module: "chat",
    action: "outbound.reply_deferred",
    msg: "finished chat reply kept for another delivery attempt",
    platform: p.platform,
    tenant_id: p.tenant_id,
    channel: p.target.channel_id,
    delay_ms,
    ...errorFields(cause),
  });
}

export async function deliverReplyText(
  deps: ReplyDeps,
  target: ChannelTarget,
  text: string,
): Promise<void> {
  const { adapter } = deps;
  const defer = (cause: unknown, delay_ms?: number) =>
    deferChatReply(
      deps,
      {
        tenant_id: target.tenant_id,
        platform: adapter.platform,
        target,
        content: { kind: "text", text },
      },
      cause,
      delay_ms,
    );
  let sent: Awaited<ReturnType<typeof sendTracked>>;
  try {
    sent = await sendTracked(adapter, adapter.platform, { ...target, kind: "message", text });
  } catch (err) {
    await defer(err);
    return;
  }
  if (sent.retry_after_ms !== undefined)
    await defer(new Error("the channel's rate limit is used up"), sent.retry_after_ms);
}

export async function postTurnCard(
  deps: { readonly db: Db; readonly adapter: ChannelGateway },
  p: {
    target: ChannelTarget;
    workspace_row_id: string;
    card: CardView | null;
    fallback: string;
  },
): Promise<void> {
  const { db, adapter } = deps;
  const { target, card } = p;
  if (!card || !adapter.postCard) {
    await adapter.send({
      ...target,
      kind: "message",
      text: card?.question ?? card?.summary ?? p.fallback,
    });
    recordChatDelivery({ platform: adapter.platform, status: "delivered" });
    return;
  }
  const posted = await adapter.postCard(target, card);
  recordChatDelivery({ platform: adapter.platform, status: "delivered" });
  await rememberCardMessage(db, {
    tenant_id: target.tenant_id,
    card_id: card.id,
    workspace_row_id: p.workspace_row_id,
    thread_id: posted.thread_id ?? target.channel_id,
    message_id: posted.platform_message_id,
  }).catch((error: unknown) =>
    logger.error({
      module: "chat",
      action: "outbound.card_message_not_recorded",
      msg: "the card was posted, but its channel message is not linked to it",
      tenant_id: target.tenant_id,
      card_id: card.id,
      ...errorFields(error),
    }),
  );
}

export async function deliverDeferredReply(
  deps: {
    readonly db: Db;
    readonly adapter: ChannelGateway;
    readonly enqueueReply: EnqueueChatReply;
  },
  workspace_row_id: string,
  job: ChatReplyJob,
): Promise<"delivered" | "deferred" | "obsolete"> {
  const { adapter, db } = deps;
  const { target, content } = job.reply;
  if (content.kind === "card") {
    const card = await currentCard(db, {
      tenant_id: job.tenant_id,
      conversation_id: content.conversation_id,
      card_id: content.card_id,
    });
    if (card?.state !== "open") return "obsolete";
    await postTurnCard({ db, adapter }, { target, workspace_row_id, card, fallback: "" });
    return "delivered";
  }
  const sent = await sendTracked(adapter, adapter.platform, {
    ...target,
    kind: "message",
    text: content.text,
  });
  if (sent.retry_after_ms === undefined) return "delivered";
  await deps.enqueueReply(job, sent.retry_after_ms);
  return "deferred";
}
