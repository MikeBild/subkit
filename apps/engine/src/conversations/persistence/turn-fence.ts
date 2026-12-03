import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq } from "drizzle-orm";
import type { Executor } from "../../db/index.ts";
import { conversationTurns } from "../../db/index.ts";

export interface TurnFence {
  readonly tenant_id: string;
  readonly conversation_id: string;
  readonly turn_id: string;
  readonly attempt_id: string;
}

export class ConversationTurnSupersededError extends Error {
  readonly code = "conversation_turn_superseded";
  constructor(readonly fence: TurnFence) {
    super("conversation turn was superseded; this attempt may no longer write");
    this.name = "ConversationTurnSupersededError";
  }
}

const scope = new AsyncLocalStorage<TurnFence>();

export function runInTurnFence<T>(fence: TurnFence | undefined, fn: () => Promise<T>): Promise<T> {
  return fence ? scope.run(fence, fn) : fn();
}

export function currentTurnFence(): TurnFence | undefined {
  return scope.getStore();
}

export async function fencedWrite<T>(
  db: Executor,
  conversation_id: string | undefined,
  write: (tx: Executor) => Promise<T>,
): Promise<T> {
  const fence = scope.getStore();
  if (!fence || (conversation_id !== undefined && fence.conversation_id !== conversation_id))
    return write(db);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: conversationTurns.id })
      .from(conversationTurns)
      .where(
        and(
          eq(conversationTurns.tenant_id, fence.tenant_id),
          eq(conversationTurns.conversation_id, fence.conversation_id),
          eq(conversationTurns.id, fence.turn_id),
          eq(conversationTurns.attempt_id, fence.attempt_id),
          eq(conversationTurns.state, "running"),
        ),
      )
      .for("share")
      .limit(1);
    if (!row) throw new ConversationTurnSupersededError(fence);
    return write(tx);
  });
}
