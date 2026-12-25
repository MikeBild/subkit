import {
  type HandoverCard,
  type HandoverOutcome,
  handoverCardOf,
  handoverChoiceOf,
} from "@shared/device/handover-card.ts";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  conversationElicitations,
  conversations,
  conversationToolCalls,
  type Db,
  deviceRunners,
  type Executor,
  taskRuns,
} from "../../db/index.ts";
import { closeHandoverViews, HandoverForbiddenError } from "../../devices/index.ts";
import { emitResourceChange } from "../../pubsub/index.ts";
import type { CONVERSATION_ABANDONED } from "../core/conversation-status.ts";
import { stepRecord } from "../core/device-tools/history.ts";
import { handoverCardInput, handoverDeadline, handoverResult } from "../core/handover-card.ts";
import {
  loadPendingCommand,
  type PendingDeviceCommand,
  recordDeviceStep,
  recordPendingCommand,
} from "../device-tool-store.ts";

export const ANSWERED_IN_CHAT = "answered_in_chat";

export interface HandoverRequest {
  readonly tenant_id: string;
  readonly conversation_id: string;
  readonly tool_call_id: string;
  readonly parent_message_id: string | null;
  readonly actor_id: string | null;
  readonly card: HandoverCard;
  readonly pending: PendingDeviceCommand;
  readonly locale: "de" | "en";
  readonly requested_at: Date;
}

export type RequestedHandover =
  | {
      readonly ok: true;
      readonly elicitation_id: string;
      readonly input: ReturnType<typeof handoverCardInput>;
    }
  | { readonly ok: false; readonly reason: typeof CONVERSATION_ABANDONED };

export async function requestHandover(
  db: Db,
  request: HandoverRequest,
): Promise<RequestedHandover> {
  const { createElicitation } = await import("../elicitations.ts");
  return await db.transaction(async (tx) => {
    const [run] = await tx
      .select({ id: taskRuns.id, deadline_at: taskRuns.deadline_at })
      .from(taskRuns)
      .where(
        and(
          eq(taskRuns.tenant_id, request.tenant_id),
          eq(taskRuns.conversation_id, request.conversation_id),
        ),
      )
      .limit(1);
    const deadline = handoverDeadline(request.requested_at, run?.deadline_at ?? null);
    const input = handoverCardInput(request.card, request.locale, deadline);
    const opening = await createElicitation(
      {
        tenant_id: request.tenant_id,
        conversation_id: request.conversation_id,
        tool_call_id: request.tool_call_id,
        parent_message_id: request.parent_message_id,
        tool_name: "ask_user_choice",
        summary: request.card.reason,
        input,
        actor_id: request.actor_id,
      },
      tx,
    );
    if (!opening.ok) return opening;
    const elicitation_id = opening.elicitation.id;
    await recordPendingCommand(tx, request.tenant_id, request.tool_call_id, request.pending);
    await tx
      .update(conversationToolCalls)
      .set({
        output: { pending: true, status: "awaiting_person", elicitation_id },
        outcome: "pending",
      })
      .where(
        and(
          eq(conversationToolCalls.tenant_id, request.tenant_id),
          eq(conversationToolCalls.id, request.tool_call_id),
        ),
      );
    await emitResourceChange(tx, {
      tenant_id: request.tenant_id,
      type: "device.handover_waiting",
      ids: {
        device_id: request.card.device_id,
        command_id: null,
        execution_id: null,
        task_run_id: run?.id ?? null,
        conversation_id: request.conversation_id,
      },
    });
    return { ok: true, elicitation_id, input };
  });
}

function outcomeOf(p: {
  readonly status: string;
  readonly output: unknown;
  readonly reason: string | null;
}): HandoverOutcome | null {
  if (p.status === "timeout") return null;
  if (p.status === "resolved") return handoverChoiceOf(p.output) ?? "stopped";
  return p.reason === ANSWERED_IN_CHAT ? "answered" : "stopped";
}

export async function settleHandover(
  tx: Executor,
  p: {
    readonly tenant_id: string;
    readonly tool_call_id: string | null;
    readonly input: unknown;
    readonly status: string;
    readonly output: unknown;
    readonly reason: string | null;
  },
): Promise<void> {
  const card = handoverCardOf(p.input);
  if (!card || p.tool_call_id === null) return;
  const call = { tenant_id: p.tenant_id, tool_call_id: p.tool_call_id };
  await closeHandoverViews(tx, { ...call, device_id: card.device_id });
  const outcome = outcomeOf(p);
  const loaded = await loadPendingCommand(tx, p.tenant_id, p.tool_call_id);
  if (loaded)
    await recordDeviceStep(tx, p.tenant_id, p.tool_call_id, {
      ...stepRecord(loaded.pending, null, p.tool_call_id),
      origin: card.website,
      ...(outcome === "continue_without" ? { declined: true } : {}),
    });
  if (outcome === null) return;
  await tx
    .update(conversationToolCalls)
    .set({
      output: handoverResult(card, outcome),
      outcome: outcome === "stopped" ? "denied" : "ok",
    })
    .where(
      and(
        eq(conversationToolCalls.tenant_id, p.tenant_id),
        eq(conversationToolCalls.id, p.tool_call_id),
      ),
    );
}

export async function assertHandoverPerson(
  db: Executor,
  p: {
    readonly tenant_id: string;
    readonly input: unknown;
    readonly principal: ResolvedPrincipal | null | undefined;
    readonly actor_id: string | null;
  },
): Promise<void> {
  const card = handoverCardOf(p.input);
  if (!card) return;
  const person = p.principal ? (p.principal.kind === "user" ? p.principal.id : null) : p.actor_id;
  const [device] = await db
    .select({ owner_user_id: deviceRunners.owner_user_id })
    .from(deviceRunners)
    .where(and(eq(deviceRunners.tenant_id, p.tenant_id), eq(deviceRunners.id, card.device_id)))
    .limit(1);
  if (!person || device?.owner_user_id !== person) throw new HandoverForbiddenError();
}

export interface WaitingHandoverCard {
  readonly tool_call_id: string;
  readonly card: HandoverCard;
  readonly pending: PendingDeviceCommand;
}

export async function waitingHandoverOf(
  db: Db,
  p: { readonly tenant_id: string; readonly conversation_id: string; readonly user_id: string },
): Promise<WaitingHandoverCard | null> {
  const [row] = await db
    .select({
      tool_call_id: conversationElicitations.tool_call_id,
      input: conversationElicitations.input,
    })
    .from(conversationElicitations)
    .innerJoin(
      conversations,
      and(
        eq(conversations.tenant_id, conversationElicitations.tenant_id),
        eq(conversations.id, conversationElicitations.conversation_id),
        eq(conversations.owner_id, p.user_id),
      ),
    )
    .innerJoin(
      deviceRunners,
      and(
        eq(deviceRunners.tenant_id, conversationElicitations.tenant_id),
        sql`${deviceRunners.id}::text = ${conversationElicitations.input} -> 'handover' ->> 'device_id'`,
        eq(deviceRunners.owner_user_id, p.user_id),
        isNull(deviceRunners.revoked_at),
      ),
    )
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.status, "pending"),
        gt(conversationElicitations.expires_at, sql`now()`),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at))
    .limit(1);
  const card = handoverCardOf(row?.input);
  if (!row?.tool_call_id || !card) return null;
  const loaded = await loadPendingCommand(db, p.tenant_id, row.tool_call_id);
  return loaded ? { tool_call_id: row.tool_call_id, card, pending: loaded.pending } : null;
}
