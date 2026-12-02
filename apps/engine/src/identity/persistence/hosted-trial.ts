import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  type Db,
  type Executor,
  hostedTrialEntitlements,
  hostedTrialOperatorBudgets,
  hostedTrialTurnReservations,
  tenants,
} from "../../db/index.ts";

import { hostedTrialModelConfig } from "../hosted-trial-model.ts";

export const HOSTED_TRIAL_MESSAGE_LIMIT = 3;
export const HOSTED_TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
export const HOSTED_TRIAL_DAILY_LIMIT_EUR = 10;
export const HOSTED_TRIAL_TOTAL_LIMIT_EUR = 100;
export const HOSTED_TRIAL_RESERVATION_MS = 10 * 60 * 1000;

export type HostedTrialRefusal =
  | "not_eligible"
  | "expired"
  | "messages_exhausted"
  | "daily_budget_exhausted"
  | "total_budget_exhausted";

export type HostedTrialReservation =
  | { ok: true; replay: boolean; lease_until: Date }
  | { ok: false; code: HostedTrialRefusal };

function utcBucket(now: Date): string {
  return `day:${now.toISOString().slice(0, 10)}`;
}

async function reclaimExpiredHostedTrialSlots(db: Db, tenant_id: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`hosted-trial:${tenant_id}`}, 0))`,
    );
    const released = await tx
      .update(hostedTrialTurnReservations)
      .set({ state: "refunded", updated_at: now })
      .where(
        and(
          eq(hostedTrialTurnReservations.tenant_id, tenant_id),
          eq(hostedTrialTurnReservations.state, "reserved"),
          sql`${hostedTrialTurnReservations.lease_until} <= ${now}`,
        ),
      )
      .returning({ consumes_message: hostedTrialTurnReservations.consumes_message });
    const releasedSlots = released.filter(
      (reservation) => reservation.consumes_message === 1,
    ).length;
    if (releasedSlots > 0)
      await tx
        .update(hostedTrialEntitlements)
        .set({
          messages_used: sql`GREATEST(0, messages_used - ${releasedSlots})`,
          updated_at: now,
        })
        .where(eq(hostedTrialEntitlements.tenant_id, tenant_id));
  });
}
export async function grantHostedTrial(
  exec: Executor,
  input: { tenant_id: string; owner_identity_id: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  const [owner] = await exec
    .select({ owner_identity_id: tenants.owner_identity_id })
    .from(tenants)
    .where(and(eq(tenants.id, input.tenant_id), isNull(tenants.deleted_at)))
    .limit(1);
  if (owner?.owner_identity_id !== input.owner_identity_id) return;
  await exec
    .insert(hostedTrialEntitlements)
    .values({
      tenant_id: input.tenant_id,
      starts_at: now,
      expires_at: new Date(now.getTime() + HOSTED_TRIAL_DURATION_MS),
      message_limit: HOSTED_TRIAL_MESSAGE_LIMIT,
    })
    .onConflictDoNothing();
}

export async function hostedTrialStatus(
  db: Db,
  input: { tenant_id: string; now?: Date },
): Promise<{
  eligible: boolean;
  state: "available" | "not_eligible" | "expired" | "messages_exhausted";
  expires_at: Date | null;
  messages_remaining: number;
}> {
  const now = input.now ?? new Date();
  await reclaimExpiredHostedTrialSlots(db, input.tenant_id, now);
  const [trial] = await db
    .select()
    .from(hostedTrialEntitlements)
    .where(eq(hostedTrialEntitlements.tenant_id, input.tenant_id))
    .limit(1);
  if (!trial || trial.expires_at <= now)
    return {
      eligible: false,
      state: trial ? "expired" : "not_eligible",
      expires_at: trial?.expires_at ?? null,
      messages_remaining: 0,
    };
  return {
    eligible: trial.messages_used < trial.message_limit,
    state: trial.messages_used < trial.message_limit ? "available" : "messages_exhausted",
    expires_at: trial.expires_at,
    messages_remaining: Math.max(0, trial.message_limit - trial.messages_used),
  };
}
export async function visibleHostedTrialStatus(db: Db, tenant_id: string) {
  const config = await hostedTrialModelConfig(db);
  const unavailable = {
    eligible: false,
    state: "not_eligible" as const,
    expires_at: null,
    messages_remaining: 0,
  };
  if (!config) return unavailable;
  const now = new Date();
  const status = await hostedTrialStatus(db, { tenant_id, now });
  if (!status.eligible) return status;
  const day = utcBucket(now);
  const rows = await db
    .select()
    // tenant-filter:exempt — operator-wide cost ceilings are deliberately instance-global.
    .from(hostedTrialOperatorBudgets) // tenant-filter:exempt — operator-wide cost ceilings are deliberately instance-global.
    .where(inArray(hostedTrialOperatorBudgets.bucket, [day, "total"]));
  const reserved = new Map(rows.map((row) => [row.bucket, row.reserved_eur]));
  if (
    (reserved.get(day) ?? 0) + config.max_cost_eur > HOSTED_TRIAL_DAILY_LIMIT_EUR ||
    (reserved.get("total") ?? 0) + config.max_cost_eur > HOSTED_TRIAL_TOTAL_LIMIT_EUR
  ) {
    return { ...status, eligible: false, state: "unavailable" as const };
  }
  return status;
}
export async function reserveHostedTrialTurn(
  db: Db,
  input: {
    tenant_id: string;
    idempotency_key: string;
    max_cost_eur: number;
    consumes_message?: boolean;
    now?: Date;
  },
): Promise<HostedTrialReservation> {
  if (!Number.isFinite(input.max_cost_eur) || input.max_cost_eur <= 0)
    throw new Error("hosted trial reservation needs a positive maximum EUR cost");
  const now = input.now ?? new Date();
  const lease = new Date(now.getTime() + HOSTED_TRIAL_RESERVATION_MS);
  await reclaimExpiredHostedTrialSlots(db, input.tenant_id, now);
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`hosted-trial:${input.tenant_id}`}, 0))`,
    );
    const [existing] = await tx
      .select()
      .from(hostedTrialTurnReservations)
      .where(
        and(
          eq(hostedTrialTurnReservations.tenant_id, input.tenant_id),
          eq(hostedTrialTurnReservations.idempotency_key, input.idempotency_key),
        ),
      )
      .limit(1);
    if (existing) return { ok: true, replay: true, lease_until: existing.lease_until };
    const [trial] = await tx
      .select()
      .from(hostedTrialEntitlements)
      .where(eq(hostedTrialEntitlements.tenant_id, input.tenant_id))
      .limit(1);
    if (!trial) return { ok: false, code: "not_eligible" };
    if (trial.expires_at <= now) return { ok: false, code: "expired" };
    if (input.consumes_message !== false && trial.messages_used >= trial.message_limit)
      return { ok: false, code: "messages_exhausted" };
    const buckets = [utcBucket(now), "total"];
    const limits = [HOSTED_TRIAL_DAILY_LIMIT_EUR, HOSTED_TRIAL_TOTAL_LIMIT_EUR];
    for (const bucket of buckets)
      await tx.execute(
        sql`INSERT INTO hosted_trial_operator_budgets (bucket) VALUES (${bucket}) ON CONFLICT (bucket) DO NOTHING`,
      );
    for (let i = 0; i < buckets.length; i += 1) {
      const read = await tx.execute(
        sql`SELECT reserved_eur FROM hosted_trial_operator_budgets WHERE bucket = ${buckets[i]!} FOR UPDATE`,
      );
      if (Number(read.rows[0]?.reserved_eur ?? 0) + input.max_cost_eur > limits[i]!)
        return { ok: false, code: i === 0 ? "daily_budget_exhausted" : "total_budget_exhausted" };
    }
    if (input.consumes_message !== false)
      await tx
        .update(hostedTrialEntitlements)
        .set({ messages_used: trial.messages_used + 1, updated_at: now })
        .where(eq(hostedTrialEntitlements.tenant_id, input.tenant_id));
    for (const bucket of buckets)
      await tx.execute(
        sql`UPDATE hosted_trial_operator_budgets SET reserved_eur = reserved_eur + ${input.max_cost_eur}, updated_at = ${now} WHERE bucket = ${bucket}`,
      );
    await tx
      .insert(hostedTrialTurnReservations)
      .values({
        tenant_id: input.tenant_id,
        idempotency_key: input.idempotency_key,
        reserved_eur: input.max_cost_eur,
        consumes_message: input.consumes_message === false ? 0 : 1,
        state: "reserved",
        lease_until: lease,
      })
      .onConflictDoUpdate({
        target: [
          hostedTrialTurnReservations.tenant_id,
          hostedTrialTurnReservations.idempotency_key,
        ],
        set: {
          reserved_eur: input.max_cost_eur,
          consumes_message: input.consumes_message === false ? 0 : 1,
          state: "reserved",
          lease_until: lease,
          updated_at: now,
        },
      });
    return { ok: true, replay: false, lease_until: lease };
  });
}

export async function commitHostedTrialTurn(
  db: Db,
  input: { tenant_id: string; idempotency_key: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`hosted-trial:${input.tenant_id}`}, 0))`,
    );
    await tx
      .update(hostedTrialTurnReservations)
      .set({ state: "committed", updated_at: now })
      .where(
        and(
          eq(hostedTrialTurnReservations.tenant_id, input.tenant_id),
          eq(hostedTrialTurnReservations.idempotency_key, input.idempotency_key),
          eq(hostedTrialTurnReservations.state, "reserved"),
          sql`${hostedTrialTurnReservations.lease_until} > ${now}`,
        ),
      );
  });
}
export async function refundHostedTrialTurn(
  db: Db,
  input: { tenant_id: string; idempotency_key: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`hosted-trial:${input.tenant_id}`}, 0))`,
    );
    const [reservation] = await tx
      .select()
      .from(hostedTrialTurnReservations)
      .where(
        and(
          eq(hostedTrialTurnReservations.tenant_id, input.tenant_id),
          eq(hostedTrialTurnReservations.idempotency_key, input.idempotency_key),
        ),
      )
      .limit(1);
    if (reservation?.state !== "reserved") return;
    await tx
      .update(hostedTrialTurnReservations)
      .set({ state: "refunded", updated_at: now })
      .where(
        and(
          eq(hostedTrialTurnReservations.tenant_id, input.tenant_id),
          eq(hostedTrialTurnReservations.idempotency_key, input.idempotency_key),
        ),
      );
    if (reservation.consumes_message === 1)
      await tx
        .update(hostedTrialEntitlements)
        .set({ messages_used: sql`GREATEST(0, messages_used - 1)`, updated_at: now })
        .where(eq(hostedTrialEntitlements.tenant_id, input.tenant_id));
  });
}
