import { AuditAction, auditAwait } from "../audit/index.ts";
import type { Db } from "../db/index.ts";
import {
  type DismissedState,
  dismissUntil,
  isOneTimeOffer,
  planSnooze,
  type SnoozePlan,
} from "../operator/index.ts";
import { emitAttentionChange } from "../pubsub/index.ts";
import {
  activeSnoozes,
  deleteSnooze,
  type SnoozeOwner,
  writeSnooze,
} from "./persistence/snoozes.ts";

export type { SnoozeOwner } from "./persistence/snoozes.ts";
export { activeSnoozes };

export async function snoozeAttention(
  db: Db,
  owner: SnoozeOwner,
  input: { attention_key: string; until: Date },
  at: Date,
): Promise<SnoozePlan> {
  const plan = planSnooze(input.until, at, input.attention_key);
  if (!plan.ok) return plan;
  await writeSnooze(
    db,
    owner,
    { attention_key: input.attention_key, snoozed_until: plan.until },
    at,
  );
  await emitAttentionChange(db, owner.tenant_id, owner.user_id);
  await auditAwait(
    {
      tenant_id: owner.tenant_id,
      actor_type: "user",
      actor_id: owner.user_id,
      action: AuditAction.ATTENTION_SNOOZED,
      resource_type: "attention",
      resource_id: null,
      result: "success",
      metadata: { attention_key: input.attention_key, until: plan.until.toISOString() },
    },
    db,
  );
  return plan;
}

export async function dismissAttention(
  db: Db,
  owner: SnoozeOwner,
  input: { attention_key: string; state: DismissedState },
  at: Date,
): Promise<Date> {
  const until = dismissUntil(input.attention_key, input.state, at);
  await writeSnooze(
    db,
    owner,
    {
      attention_key: input.attention_key,
      snoozed_until: until,
      dismissed_state: isOneTimeOffer(input.attention_key) ? null : input.state,
    },
    at,
  );
  await emitAttentionChange(db, owner.tenant_id, owner.user_id);
  await auditAwait(
    {
      tenant_id: owner.tenant_id,
      actor_type: "user",
      actor_id: owner.user_id,
      action: AuditAction.ATTENTION_DISMISSED,
      resource_type: "attention",
      resource_id: null,
      result: "success",
      metadata: { attention_key: input.attention_key },
    },
    db,
  );
  return until;
}

export async function unsnoozeAttention(
  db: Db,
  owner: SnoozeOwner,
  attention_key: string,
): Promise<boolean> {
  const removed = await deleteSnooze(db, owner, attention_key);
  if (removed) {
    await emitAttentionChange(db, owner.tenant_id, owner.user_id);
    await auditAwait(
      {
        tenant_id: owner.tenant_id,
        actor_type: "user",
        actor_id: owner.user_id,
        action: AuditAction.ATTENTION_UNSNOOZED,
        resource_type: "attention",
        resource_id: null,
        result: "success",
        metadata: { attention_key },
      },
      db,
    );
  }
  return removed;
}
