import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import {
  activeUserRow,
  dueRelayedSupportCards,
  writeCardPayload,
} from "./persistence/support-rows.ts";
import { replyToSupportRequest, SUPPORT_SUBJECT } from "./support.ts";
import {
  installedSupportWorkflow,
  remoteSupportStatus,
  runSupportWorkflow,
  SUPPORT_READ_WORKFLOW,
  SUPPORT_RELAY,
} from "./support-relay.ts";

export const SUPPORT_POLL_INTERVAL_MS = 5 * 60_000;
const SUPPORT_POLL_BATCH = 50;

async function requesterPrincipal(
  db: Db,
  tenant_id: string,
  user_id: string,
): Promise<ResolvedPrincipal | null> {
  const row = await activeUserRow(db, tenant_id, user_id);
  if (!row) return null;
  return {
    provider: "support_relay",
    kind: "user",
    id: user_id,
    tenant_id,
    roles: [row.role],
    ...(row.email ? { email: row.email } : {}),
  };
}

export interface SupportPollTally {
  checked: number;
  updated: number;
  failed: number;
}

export async function pollSupportReplies(db: Db, now: Date): Promise<SupportPollTally> {
  const due = new Date(now.getTime() - SUPPORT_POLL_INTERVAL_MS).toISOString();
  const cards = await dueRelayedSupportCards(db, {
    relay: SUPPORT_RELAY,
    subject_type: SUPPORT_SUBJECT,
    due,
    limit: SUPPORT_POLL_BATCH,
  });
  const tally: SupportPollTally = { checked: 0, updated: 0, failed: 0 };
  for (const card of cards) {
    tally.checked++;
    try {
      if (await pollOne(db, card, now)) tally.updated++;
    } catch (error) {
      tally.failed++;
      logger.warn({
        module: "support",
        action: "reply_poll.failed",
        msg: "reading a support request from the central support failed",
        tenant_id: card.tenant_id,
        card_id: card.id,
        ...errorFields(error),
      });
    }
  }
  return tally;
}

async function pollOne(
  db: Db,
  card: {
    id: string;
    tenant_id: string;
    subject_id: string | null;
    payload: Record<string, unknown>;
  },
  now: Date,
): Promise<boolean> {
  const { remote_number, requester_id } = card.payload;
  const polled = { polled_at: now.toISOString() };
  const read = await installedSupportWorkflow(db, card.tenant_id, SUPPORT_READ_WORKFLOW);
  const principal =
    typeof requester_id === "string"
      ? await requesterPrincipal(db, card.tenant_id, requester_id)
      : null;
  const markPolled = () =>
    writeCardPayload(db, {
      tenant_id: card.tenant_id,
      card_id: card.id,
      payload: { ...card.payload, ...polled },
    });
  if (!read || !principal || typeof remote_number !== "number" || !card.subject_id) {
    await markPolled();
    return false;
  }
  const output = await runSupportWorkflow(db, principal, read, { number: remote_number });
  const answer = typeof output.answer === "string" && output.answer.trim() ? output.answer : null;
  const fresh = answer !== null && answer !== card.payload.remote_answer;
  const status = remoteSupportStatus(output.status);
  if (!fresh && status === card.payload.support_status) {
    await markPolled();
    return false;
  }
  await replyToSupportRequest(db, {
    tenant_id: card.tenant_id,
    intake_item_id: card.subject_id,
    status: fresh && status === "sent" ? "in_progress" : status,
    principal,
    payload: { ...polled, ...(answer !== null ? { remote_answer: answer } : {}) },
    ...(fresh ? { message: answer } : {}),
  });
  return true;
}
