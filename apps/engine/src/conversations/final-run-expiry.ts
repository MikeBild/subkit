import { isFinalRunCard } from "@shared/typed-reply.ts";
import type { Db } from "../db/index.ts";
import { expireElicitationAndReactivate } from "./elicitations.ts";
import { pendingCardsPastDeadline } from "./persistence/final-run-due.ts";

export function elicitationDue(expires_at: Date | null, now: Date = new Date()): boolean {
  return expires_at !== null && expires_at.getTime() <= now.getTime();
}

export async function expireDueFinalRunCards(
  db: Db,
  p: { tenant_id: string; conversation_id: string },
): Promise<number> {
  const due = await pendingCardsPastDeadline(db, p);
  let expired = 0;
  for (const card of due.filter(isFinalRunCard)) {
    const resolution = await expireElicitationAndReactivate(
      {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        id: card.id,
        reason: "prompt_expired",
      },
      db,
    );
    if (resolution.kind === "resolved") expired += 1;
  }
  return expired;
}
