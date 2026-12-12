import { and, eq, sql } from "drizzle-orm";
import type { Db, Executor } from "../db/client.ts";
import { connectors } from "../db/schema/index.ts";
import { logger } from "../logging/index.ts";
import { now } from "../utils/index.ts";
import {
  type CircuitFailure,
  type CircuitFailureDecision,
  circuitAfterFailure,
} from "./core/circuit-policy.ts";
import { setConnectorHealth } from "./health-state.ts";

const CLEARED_PAUSE = {
  circuit_opened_at: null,
  circuit_open_until: null,
  circuit_pause_ms: null,
  circuit_probe_until: null,
} as const;

export async function persistCircuitState(
  db: Db,
  connector: { tenant_id: string; id: string },
  set: { circuit_state: "closed" | "half-open"; circuit_failure_count?: number },
): Promise<void> {
  try {
    await db
      .update(connectors)
      .set(set.circuit_state === "closed" ? { ...set, ...CLEARED_PAUSE } : set)
      .where(and(eq(connectors.tenant_id, connector.tenant_id), eq(connectors.id, connector.id)));
    logger.info({
      module: "connectors",
      action: "connector.circuit.transition",
      tenant_id: connector.tenant_id,
      connector_id: connector.id,
      circuit_state: set.circuit_state,
    });
  } catch (err) {
    logger.warn({
      module: "connectors",
      action: "connector.circuit.update_failed",
      msg: "circuit-breaker state write failed",
      tenant_id: connector.tenant_id,
      connector_id: connector.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function claimCircuitProbe(
  db: Executor,
  connector: { tenant_id: string; id: string },
  now_ms: number,
): Promise<boolean> {
  const at = new Date(now_ms).toISOString();
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE connectors
       SET circuit_state = 'half-open',
           circuit_probe_until = ${at}::timestamptz + make_interval(secs => circuit_reset_ms / 1000.0)
     WHERE id = ${connector.id} AND tenant_id = ${connector.tenant_id}
       AND ((circuit_state = 'open'
             AND COALESCE(circuit_open_until,
                          circuit_opened_at + make_interval(secs => circuit_reset_ms / 1000.0),
                          ${at}::timestamptz) <= ${at}::timestamptz)
            OR (circuit_state = 'half-open'
                AND (circuit_probe_until IS NULL OR circuit_probe_until <= ${at}::timestamptz)))
    RETURNING id
  `);
  const claimed = rows.rows.length > 0;
  if (claimed) {
    logger.info({
      module: "connectors",
      action: "connector.circuit.transition",
      tenant_id: connector.tenant_id,
      connector_id: connector.id,
      circuit_state: "half-open",
    });
  }
  return claimed;
}

interface FailureRow {
  slug: string;
  circuit_state: string;
  circuit_failure_count: number;
  circuit_threshold: number;
  circuit_reset_ms: number;
  circuit_open_until: Date | null;
  circuit_pause_ms: number | null;
  health_state: string;
  needs_reauth: boolean;
}

const OUTRANKS_RATE_LIMIT = new Set(["needs_update", "needs_reauth"]);

export async function recordCircuitFailure(
  db: Db,
  connector: { tenant_id: string; id: string },
  failure?: CircuitFailure,
): Promise<CircuitFailureDecision | null> {
  const observed = failure ?? {
    started_at_ms: now(),
    now_ms: now(),
    rate_limited: false,
    retry_after_ms: null,
  };
  try {
    const outcome = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          slug: connectors.slug,
          circuit_state: connectors.circuit_state,
          circuit_failure_count: connectors.circuit_failure_count,
          circuit_threshold: connectors.circuit_threshold,
          circuit_reset_ms: connectors.circuit_reset_ms,
          circuit_open_until: connectors.circuit_open_until,
          circuit_pause_ms: connectors.circuit_pause_ms,
          health_state: connectors.health_state,
          needs_reauth: connectors.needs_reauth,
        })
        .from(connectors)
        .where(and(eq(connectors.tenant_id, connector.tenant_id), eq(connectors.id, connector.id)))
        .for("update");
      const row: FailureRow | undefined = rows[0];
      if (!row) return null;
      const decision = circuitAfterFailure(row, observed);
      await tx
        .update(connectors)
        .set(decision.set)
        .where(and(eq(connectors.tenant_id, connector.tenant_id), eq(connectors.id, connector.id)));
      return { row, decision };
    });
    if (!outcome) return null;
    const { row, decision } = outcome;
    if (decision.opens) {
      logger.warn({
        module: "connectors",
        action: "connector.circuit.opened",
        msg: "connector circuit breaker opened — requests blocked until the pause ends",
        tenant_id: connector.tenant_id,
        connector_id: connector.id,
        circuit_failure_count: decision.set.circuit_failure_count,
        circuit_threshold: row.circuit_threshold,
        rate_limited: observed.rate_limited,
        retry_after_ms: observed.retry_after_ms,
        pause_ms: decision.pause_ms,
        grew: decision.grows,
        open_until: decision.set.circuit_open_until?.toISOString() ?? null,
      });
      if (
        observed.rate_limited &&
        !row.needs_reauth &&
        !OUTRANKS_RATE_LIMIT.has(row.health_state)
      ) {
        await setConnectorHealth(
          db,
          { id: connector.id, tenant_id: connector.tenant_id, slug: row.slug },
          {
            state: "degraded",
            reason: `rate-limited by the provider; calls pause until ${decision.set.circuit_open_until?.toISOString()}`,
            error_code: "rate_limited",
          },
        );
      }
    }
    return decision;
  } catch (err) {
    logger.warn({
      module: "connectors",
      action: "connector.circuit.update_failed",
      msg: "circuit-breaker failure write failed",
      tenant_id: connector.tenant_id,
      connector_id: connector.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function clearRateLimitHealth(
  db: Db,
  connector: { tenant_id: string; id: string; slug: string; health_error_code?: string | null },
): Promise<void> {
  if (connector.health_error_code !== "rate_limited") return;
  try {
    await setConnectorHealth(db, connector, {
      state: "ok",
      reason: "probe call answered — the provider's rate limit is over",
    });
  } catch (err) {
    logger.warn({
      module: "connectors",
      action: "connector.circuit.update_failed",
      msg: "clearing the rate-limit health failed",
      tenant_id: connector.tenant_id,
      connector_id: connector.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function resetCircuitBreaker(
  db: Executor,
  tenant_id: string,
  connector_id: string,
): Promise<{ circuit_state: string; circuit_failure_count: number } | null> {
  const rows = await db.execute<{ prev_state: string; prev_count: number }>(sql`
    UPDATE connectors AS c
       SET circuit_state = 'closed',
           circuit_failure_count = 0,
           circuit_opened_at = NULL,
           circuit_open_until = NULL,
           circuit_pause_ms = NULL,
           circuit_probe_until = NULL
      FROM (SELECT id, circuit_state AS prev_state, circuit_failure_count AS prev_count
              FROM connectors
             WHERE id = ${connector_id} AND tenant_id = ${tenant_id}
               AND (circuit_state <> 'closed'
                    OR circuit_failure_count <> 0
                    OR circuit_opened_at IS NOT NULL
                    OR circuit_open_until IS NOT NULL)
             FOR UPDATE) AS prev
     WHERE c.id = prev.id
    RETURNING prev.prev_state, prev.prev_count
  `);
  const prev = rows.rows[0];
  if (!prev) return null;
  logger.info({
    module: "connectors",
    action: "connector.circuit.transition",
    tenant_id,
    connector_id,
    circuit_state: "closed",
    from_state: prev.prev_state,
  });
  return { circuit_state: prev.prev_state, circuit_failure_count: Number(prev.prev_count) };
}
