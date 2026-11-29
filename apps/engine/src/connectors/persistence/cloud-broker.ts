import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../../db/index.ts";
import { cloudBrokerDeliveries, cloudBrokerInstances } from "../../db/index.ts";
import {
  BrokerPublicKey,
  BrokerRegistration,
  BrokerRevocation,
  BrokerStart,
  brokerReplayKey,
  encryptBrokerDelivery,
  verifyBrokerSignature,
} from "../cloud-broker.ts";

const MAX_SKEW_MS = 5 * 60_000;

export class CloudBrokerError extends Error {
  constructor(readonly code: "invalid_signature" | "replay" | "not_found" | "revoked" | "expired") {
    super(code);
  }
}

function timely(issuedAt: string, now: Date): boolean {
  const ms = Date.parse(issuedAt);
  return Number.isFinite(ms) && Math.abs(now.getTime() - ms) <= MAX_SKEW_MS;
}

export async function registerCloudBrokerInstance(input: {
  db: Db;
  body: string;
  signature: string;
  now?: Date;
}): Promise<{ instance_id: string }> {
  const payload = BrokerRegistration.parse(JSON.parse(input.body));
  const now = input.now ?? new Date();
  if (!timely(payload.issued_at, now)) throw new CloudBrokerError("invalid_signature");
  if (!(await verifyBrokerSignature({ ...payload, body: input.body, signature: input.signature })))
    throw new CloudBrokerError("invalid_signature");
  const instance_id = randomUUID();
  await input.db.insert(cloudBrokerInstances).values({
    id: instance_id,
    signing_public_key: payload.public_key,
    transport_public_key: payload.transport_public_key,
  });
  return { instance_id };
}

export async function authenticateCloudBrokerRequest(input: {
  db: Db;
  body: string;
  signature: string;
  delivery_id?: string;
  now?: Date;
}): Promise<{ instance_id: string; provider: z.infer<typeof BrokerStart>["provider"] }> {
  const payload = BrokerStart.parse(JSON.parse(input.body));
  if (payload.delivery_id !== input.delivery_id) throw new CloudBrokerError("invalid_signature");
  const now = input.now ?? new Date();
  if (!timely(payload.issued_at, now)) throw new CloudBrokerError("invalid_signature");
  // tenant-filter:exempt — the broker registry identifies self-hosted installations by instance ID.
  const [instance] = await input.db
    .select()
    .from(cloudBrokerInstances)
    .where(eq(cloudBrokerInstances.id, payload.instance_id))
    .limit(1);
  if (!instance) throw new CloudBrokerError("not_found");
  if (instance.revoked_at) throw new CloudBrokerError("revoked");
  if (
    !(await verifyBrokerSignature({
      public_key: BrokerPublicKey.parse(instance.signing_public_key),
      issued_at: payload.issued_at,
      nonce: payload.nonce,
      body: input.body,
      signature: input.signature,
    }))
  )
    throw new CloudBrokerError("invalid_signature");
  const replay = brokerReplayKey(payload.instance_id, payload.nonce);
  // tenant-filter:exempt — replay protection belongs to the authenticated broker instance.
  const exists = await input.db
    .select({ id: cloudBrokerDeliveries.id })
    .from(cloudBrokerDeliveries)
    .where(
      and(
        eq(cloudBrokerDeliveries.instance_id, payload.instance_id),
        eq(cloudBrokerDeliveries.nonce_sha256, replay),
      ),
    )
    .limit(1);
  if (exists[0]) throw new CloudBrokerError("replay");
  return { instance_id: payload.instance_id, provider: payload.provider };
}

export async function revokeCloudBrokerInstance(input: {
  db: Db;
  body: string;
  signature: string;
  now?: Date;
}): Promise<void> {
  const payload = BrokerRevocation.parse(JSON.parse(input.body));
  const now = input.now ?? new Date();
  if (!timely(payload.issued_at, now)) throw new CloudBrokerError("invalid_signature");
  // tenant-filter:exempt — the broker registry identifies self-hosted installations by instance ID.
  const [instance] = await input.db
    .select({
      signing_public_key: cloudBrokerInstances.signing_public_key,
      revoked_at: cloudBrokerInstances.revoked_at,
    })
    .from(cloudBrokerInstances)
    .where(eq(cloudBrokerInstances.id, payload.instance_id))
    .limit(1);
  if (!instance) throw new CloudBrokerError("not_found");
  if (
    !(await verifyBrokerSignature({
      public_key: BrokerPublicKey.parse(instance.signing_public_key),
      issued_at: payload.issued_at,
      nonce: payload.nonce,
      body: input.body,
      signature: input.signature,
    }))
  )
    throw new CloudBrokerError("invalid_signature");
  if (instance.revoked_at) return;
  await input.db
    .update(cloudBrokerInstances)
    .set({ revoked_at: now })
    .where(
      and(
        eq(cloudBrokerInstances.id, payload.instance_id),
        isNull(cloudBrokerInstances.revoked_at),
      ),
    );
}

export async function storeBrokerDelivery(input: {
  db: Db;
  instance_id: string;
  provider: z.infer<typeof BrokerStart>["provider"];
  nonce: string;
  token: Record<string, unknown>;
  now?: Date;
}): Promise<{ delivery_id: string }> {
  const now = input.now ?? new Date();
  // tenant-filter:exempt — the broker registry identifies self-hosted installations by instance ID.
  const [instance] = await input.db
    .select()
    .from(cloudBrokerInstances)
    .where(
      and(eq(cloudBrokerInstances.id, input.instance_id), isNull(cloudBrokerInstances.revoked_at)),
    )
    .limit(1);
  if (!instance) throw new CloudBrokerError("revoked");
  const delivery_id = randomUUID();
  const envelope = await encryptBrokerDelivery({
    delivery_id,
    provider: input.provider,
    transport_public_key: BrokerPublicKey.parse(instance.transport_public_key),
    token: input.token,
  });
  await input.db.insert(cloudBrokerDeliveries).values({
    id: delivery_id,
    instance_id: input.instance_id,
    provider: input.provider,
    envelope: { delivery_id, ...envelope },
    nonce_sha256: brokerReplayKey(input.instance_id, input.nonce),
    expires_at: new Date(now.getTime() + 5 * 60_000),
  });
  return { delivery_id };
}

export async function reserveBrokerOAuthStart(input: {
  db: Db;
  instance_id: string;
  provider: z.infer<typeof BrokerStart>["provider"];
  nonce: string;
  now?: Date;
}): Promise<{ delivery_id: string }> {
  const now = input.now ?? new Date();
  // tenant-filter:exempt — the broker registry identifies self-hosted installations by instance ID.
  const [instance] = await input.db
    .select({ id: cloudBrokerInstances.id, revoked_at: cloudBrokerInstances.revoked_at })
    .from(cloudBrokerInstances)
    .where(eq(cloudBrokerInstances.id, input.instance_id))
    .limit(1);
  if (!instance) throw new CloudBrokerError("not_found");
  if (instance.revoked_at) throw new CloudBrokerError("revoked");
  const delivery_id = randomUUID();
  try {
    await input.db.insert(cloudBrokerDeliveries).values({
      id: delivery_id,
      instance_id: input.instance_id,
      provider: input.provider,
      envelope: { pending: true },
      nonce_sha256: brokerReplayKey(input.instance_id, input.nonce),
      expires_at: new Date(now.getTime() + 5 * 60_000),
    });
  } catch (error) {
    const code =
      (error as { code?: string; cause?: { code?: string } }).code ??
      (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") throw new CloudBrokerError("replay");
    throw error;
  }
  return { delivery_id };
}

export async function completeBrokerDelivery(input: {
  db: Db;
  delivery_id: string;
  exchangeCode(provider: z.infer<typeof BrokerStart>["provider"]): Promise<Record<string, unknown>>;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  // tenant-filter:exempt — the opaque callback state identifies the delivery and its receiving instance.
  const [row] = await input.db
    .select({
      instance_id: cloudBrokerDeliveries.instance_id,
      provider: cloudBrokerDeliveries.provider,
      expires_at: cloudBrokerDeliveries.expires_at,
      consumed_at: cloudBrokerDeliveries.consumed_at,
      pending: sql<boolean>`${cloudBrokerDeliveries.envelope} @> '{"pending":true}'::jsonb`,
      transport_public_key: cloudBrokerInstances.transport_public_key,
      revoked_at: cloudBrokerInstances.revoked_at,
    })
    .from(cloudBrokerDeliveries)
    .innerJoin(cloudBrokerInstances, eq(cloudBrokerInstances.id, cloudBrokerDeliveries.instance_id))
    .where(eq(cloudBrokerDeliveries.id, input.delivery_id))
    .limit(1);
  if (!row) throw new CloudBrokerError("not_found");
  if (row.revoked_at) throw new CloudBrokerError("revoked");
  if (row.consumed_at || row.expires_at <= now) throw new CloudBrokerError("expired");
  if (!row.pending) throw new CloudBrokerError("replay");
  const provider = BrokerStart.shape.provider.parse(row.provider);
  const envelope = await encryptBrokerDelivery({
    delivery_id: input.delivery_id,
    provider,
    transport_public_key: BrokerPublicKey.parse(row.transport_public_key),
    token: await input.exchangeCode(provider),
  });
  const updated = await input.db
    .update(cloudBrokerDeliveries)
    .set({ envelope: { delivery_id: input.delivery_id, ...envelope } })
    .where(
      and(
        eq(cloudBrokerDeliveries.id, input.delivery_id),
        isNull(cloudBrokerDeliveries.consumed_at),
        sql`${cloudBrokerDeliveries.envelope} @> '{"pending":true}'::jsonb`,
      ),
    )
    .returning({ id: cloudBrokerDeliveries.id });
  if (!updated.length) throw new CloudBrokerError("replay");
}

export async function consumeBrokerDelivery(input: {
  db: Db;
  instance_id: string;
  delivery_id: string;
  provider: z.infer<typeof BrokerStart>["provider"];
  now?: Date;
}): Promise<unknown> {
  const now = input.now ?? new Date();
  const result = await input.db.execute(sql`
    update cloud_broker_deliveries
    set consumed_at = ${now}
    where id = ${input.delivery_id}
      and instance_id = ${input.instance_id}
      and provider = ${input.provider}
      and consumed_at is null
      and not (envelope @> '{"pending":true}'::jsonb)
      and expires_at > ${now}
      and exists (
        select 1 from cloud_broker_instances
        where cloud_broker_instances.id = cloud_broker_deliveries.instance_id
          and cloud_broker_instances.revoked_at is null
      )
    returning envelope`);
  const row = result.rows[0] as { envelope?: unknown } | undefined;
  if (!row?.envelope || (row.envelope as { pending?: boolean }).pending)
    throw new CloudBrokerError("expired");
  return row.envelope;
}

export async function brokerDeliveryStatus(input: {
  db: Db;
  instance_id: string;
  delivery_id: string;
  provider: z.infer<typeof BrokerStart>["provider"];
  now?: Date;
}): Promise<"pending" | "ready"> {
  const now = input.now ?? new Date();
  // tenant-filter:exempt — broker deliveries belong to the signing instance and are filtered by its verified ID.
  const [row] = await input.db
    .select({
      expires_at: cloudBrokerDeliveries.expires_at,
      consumed_at: cloudBrokerDeliveries.consumed_at,
      pending: sql<boolean>`${cloudBrokerDeliveries.envelope} @> '{"pending":true}'::jsonb`,
      revoked_at: cloudBrokerInstances.revoked_at,
    })
    .from(cloudBrokerDeliveries)
    .innerJoin(cloudBrokerInstances, eq(cloudBrokerInstances.id, cloudBrokerDeliveries.instance_id))
    .where(
      and(
        eq(cloudBrokerDeliveries.id, input.delivery_id),
        eq(cloudBrokerDeliveries.instance_id, input.instance_id),
        eq(cloudBrokerDeliveries.provider, input.provider),
      ),
    )
    .limit(1);
  if (!row || row.revoked_at || row.consumed_at || row.expires_at <= now)
    throw new CloudBrokerError("expired");
  return row.pending ? "pending" : "ready";
}
