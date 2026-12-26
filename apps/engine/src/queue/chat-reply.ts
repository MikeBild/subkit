import type { PgBoss } from "pg-boss";
import type { EnqueueChatReply } from "../chat/index.ts";
import { CHAT_EVENT_QUEUE } from "./queues.ts";

const REPLY_RETRY = { retryLimit: 6, retryDelay: 10, retryBackoff: true } as const;

export function chatReplyEnqueuer(boss: () => Pick<PgBoss, "send">): EnqueueChatReply {
  return async (job, delay_ms) => {
    const id = await boss().send(CHAT_EVENT_QUEUE, job, {
      ...REPLY_RETRY,
      startAfter: Math.max(1, Math.ceil(delay_ms / 1000)),
    });
    if (!id) throw new Error("chat reply could not be queued for another delivery attempt");
  };
}
