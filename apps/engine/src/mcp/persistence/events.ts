import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lt, lte, or } from "drizzle-orm";
import {
  connectors,
  type Db,
  type Executor,
  externalCallMetering,
  externalMcpEventBindings,
  externalMcpEventSeen,
  roles,
  systemAccounts,
  users,
  workflows,
} from "../../db/index.ts";

export type EventBinding = {
  id: string;
  tenant_id: string;
  connector_id: string;
  workflow_id: string;
  event_name: string;
  arguments: Record<string, unknown>;
  cursor: string | null;
  actor_id: string;
  actor_type: string;
};
export async function claimEventBinding(db: Db, id: string, tenant_id?: string) {
  const now = new Date();
  const token = randomUUID();
  const [row] = await db
    .update(externalMcpEventBindings)
    .set({ lease_token: token, lease_until: new Date(now.getTime() + 30_000), updated_at: now })
    .where(
      and(
        eq(externalMcpEventBindings.id, id),
        ...(tenant_id ? [eq(externalMcpEventBindings.tenant_id, tenant_id)] : []),
        eq(externalMcpEventBindings.active, "true"),
        or(
          isNull(externalMcpEventBindings.lease_until),
          lt(externalMcpEventBindings.lease_until, now),
        ),
      ),
    )
    .returning();
  return row ? { binding: row as EventBinding, token } : null;
}
export async function settleEventBinding(
  db: Db,
  binding: EventBinding,
  token: string,
  result: { cursor: string | null; nextPollMs: number; hasMore: boolean },
  deliver: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<number>,
) {
  return db.transaction(async (tx) => {
    const triggered = await deliver(tx);
    const delay = result.hasMore ? 0 : Math.min(300_000, Math.max(1000, result.nextPollMs));
    await tx
      .update(externalMcpEventBindings)
      .set({
        cursor: result.cursor,
        poll_interval_ms: Math.min(300_000, Math.max(1000, result.nextPollMs)),
        next_poll_at: new Date(Date.now() + delay),
        lease_token: null,
        lease_until: null,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(externalMcpEventBindings.id, binding.id),
          eq(externalMcpEventBindings.lease_token, token),
        ),
      );
    return triggered;
  });
}
export async function recordEventOnce(tx: Executor, binding: EventBinding, event_id: string) {
  const rows = await tx
    .insert(externalMcpEventSeen)
    .values({ tenant_id: binding.tenant_id, binding_id: binding.id, event_id })
    .onConflictDoNothing()
    .returning({ event_id: externalMcpEventSeen.event_id });
  return rows.length > 0;
}
export async function releaseEventBinding(db: Db, binding: EventBinding, token: string) {
  await db
    .update(externalMcpEventBindings)
    .set({
      lease_token: null,
      lease_until: null,
      next_poll_at: new Date(Date.now() + 1000),
      updated_at: new Date(),
    })
    .where(
      and(
        eq(externalMcpEventBindings.id, binding.id),
        eq(externalMcpEventBindings.lease_token, token),
      ),
    );
}
export async function meterEventPoll(
  db: Db,
  binding: EventBinding,
  started: number,
  result: "ok" | "error",
  error?: string,
) {
  await db.insert(externalCallMetering).values({
    tenant_id: binding.tenant_id,
    provider: "mcp",
    operation: "events.poll",
    units: 1,
    latency_ms: Date.now() - started,
    result,
    ...(error ? { error } : {}),
    month_bucket: new Date().getUTCFullYear() * 100 + new Date().getUTCMonth() + 1,
  });
}
export async function dueEventBindingIds(db: Db, tenant_id: string, limit = 100) {
  const now = new Date();
  const rows = await db
    .select({ id: externalMcpEventBindings.id })
    .from(externalMcpEventBindings)
    .where(
      and(
        eq(externalMcpEventBindings.tenant_id, tenant_id),
        eq(externalMcpEventBindings.active, "true"),
        or(
          isNull(externalMcpEventBindings.next_poll_at),
          lte(externalMcpEventBindings.next_poll_at, now),
        ),
        or(
          isNull(externalMcpEventBindings.lease_until),
          lt(externalMcpEventBindings.lease_until, now),
        ),
      ),
    )
    .limit(limit);
  return rows.map((row) => row.id);
}
export async function dueEventBindingsForSystemSweep(db: Db, limit = 100) {
  const now = new Date();
  return db
    .select({ id: externalMcpEventBindings.id, tenant_id: externalMcpEventBindings.tenant_id })
    .from(externalMcpEventBindings) // tenant-filter:exempt — bounded scheduler routing across all tenants.
    .where(
      and(
        eq(externalMcpEventBindings.active, "true"),
        or(
          isNull(externalMcpEventBindings.next_poll_at),
          lte(externalMcpEventBindings.next_poll_at, now),
        ),
        or(
          isNull(externalMcpEventBindings.lease_until),
          lt(externalMcpEventBindings.lease_until, now),
        ),
      ),
    )
    .orderBy(asc(externalMcpEventBindings.next_poll_at), asc(externalMcpEventBindings.id))
    .limit(limit);
}
export async function pruneSeenMcpEvents(db: Db) {
  await db
    .delete(externalMcpEventSeen)
    .where(lt(externalMcpEventSeen.seen_at, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));
}
export async function eventBindingRole(
  db: Db,
  binding: { tenant_id: string; actor_id: string; actor_type: string },
) {
  const table = binding.actor_type === "system_account" ? systemAccounts : users;
  const [row] = await db
    .select({ role: roles.name })
    .from(table)
    .leftJoin(roles, eq(roles.id, table.role_id))
    .where(and(eq(table.tenant_id, binding.tenant_id), eq(table.id, binding.actor_id)))
    .limit(1);
  return row?.role ?? null;
}

export async function findEventBindingTargets(
  db: Db,
  tenant_id: string,
  connector_id: string,
  workflow_id: string,
) {
  const [[connector], [workflow]] = await Promise.all([
    db
      .select({ id: connectors.id, driver: connectors.driver, enabled: connectors.enabled })
      .from(connectors)
      .where(and(eq(connectors.tenant_id, tenant_id), eq(connectors.id, connector_id)))
      .limit(1),
    db
      .select({ id: workflows.id })
      .from(workflows)
      .where(and(eq(workflows.tenant_id, tenant_id), eq(workflows.id, workflow_id)))
      .limit(1),
  ]);
  return { connector, workflow };
}

export async function createEventBinding(
  db: Db,
  input: {
    tenant_id: string;
    connector_id: string;
    workflow_id: string;
    event_name: string;
    arguments: Record<string, unknown>;
    actor_id: string;
    actor_type: "user" | "system_account";
  },
) {
  const [binding] = await db
    .insert(externalMcpEventBindings)
    .values({ ...input, next_poll_at: new Date() })
    .returning();
  return binding!;
}

export async function listEventBindings(db: Db, tenant_id: string, actor_id: string) {
  return db
    .select()
    .from(externalMcpEventBindings)
    .where(
      and(
        eq(externalMcpEventBindings.tenant_id, tenant_id),
        eq(externalMcpEventBindings.actor_id, actor_id),
      ),
    );
}

export async function deleteEventBinding(db: Db, tenant_id: string, actor_id: string, id: string) {
  return db
    .delete(externalMcpEventBindings)
    .where(
      and(
        eq(externalMcpEventBindings.tenant_id, tenant_id),
        eq(externalMcpEventBindings.id, id),
        eq(externalMcpEventBindings.actor_id, actor_id),
      ),
    )
    .returning({ id: externalMcpEventBindings.id });
}
