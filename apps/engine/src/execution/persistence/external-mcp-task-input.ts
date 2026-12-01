import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import { canonicalJson, sha256HexOfText } from "../../crypto/index.ts";
import { type Db, executions, externalMcpTasks } from "../../db/index.ts";
import { findVisibleExecution } from "../visible-reads.ts";

type InputRequests = Record<string, unknown>;

export function externalMcpInputRevision(request: unknown): string {
  return sha256HexOfText(canonicalJson(request));
}

function question(request: unknown): request is { method: "elicitation/create"; params: object } {
  if (!request || typeof request !== "object") return false;
  const row = request as { method?: unknown; params?: unknown };
  return (
    row.method === "elicitation/create" && row.params !== null && typeof row.params === "object"
  );
}

export type ExternalMcpInputTask = {
  id: string;
  step_key: string;
  input_requests: Array<{ id: string; revision: string; request: unknown }>;
};

export async function listExternalMcpInputTasks(
  db: Db,
  tenant_id: string,
  execution_id: string,
  principal: ResolvedPrincipal,
): Promise<ExternalMcpInputTask[] | null> {
  if (!(await findVisibleExecution(db, tenant_id, execution_id, principal))) return null;
  const rows = await db
    .select({
      id: externalMcpTasks.id,
      step_key: externalMcpTasks.step_key,
      input_requests: externalMcpTasks.input_requests,
    })
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, tenant_id),
        eq(externalMcpTasks.execution_id, execution_id),
        eq(externalMcpTasks.status, "input_required"),
      ),
    );
  return rows
    .map((row) => {
      const requests =
        row.input_requests && typeof row.input_requests === "object"
          ? (row.input_requests as InputRequests)
          : {};
      return {
        id: row.id,
        step_key: row.step_key,
        input_requests: Object.entries(requests)
          .filter(([, request]) => question(request))
          .map(([id, request]) => ({ id, revision: externalMcpInputRevision(request), request })),
      };
    })
    .filter((row) => row.input_requests.length > 0);
}

export async function claimExternalMcpInput(
  db: Db,
  p: {
    tenant_id: string;
    execution_id: string;
    external_task_id: string;
    input_request_id: string;
    input_request_revision: string;
    principal: ResolvedPrincipal;
  },
) {
  if (!(await findVisibleExecution(db, p.tenant_id, p.execution_id, p.principal)))
    return { kind: "not_found" as const };
  const [row] = await db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, p.tenant_id),
        eq(externalMcpTasks.execution_id, p.execution_id),
        eq(externalMcpTasks.id, p.external_task_id),
      ),
    )
    .limit(1);
  if (row?.status !== "input_required") return { kind: "not_pending" as const };
  if (row.actor_id && row.actor_id !== p.principal.id) return { kind: "forbidden" as const };
  const requests =
    row.input_requests && typeof row.input_requests === "object"
      ? (row.input_requests as InputRequests)
      : null;
  const request = requests?.[p.input_request_id];
  if (!question(request) || externalMcpInputRevision(request) !== p.input_request_revision)
    return { kind: "stale" as const };

  const [execution] = await db
    .select({ execution_mode: executions.execution_mode })
    .from(executions)
    .where(and(eq(executions.tenant_id, row.tenant_id), eq(executions.id, row.execution_id)))
    .limit(1);
  if (!execution) return { kind: "not_found" as const };

  const lease_token = randomUUID();
  const lease_until = new Date(Date.now() + 30_000);
  const [claimed] = await db
    .update(externalMcpTasks)
    .set({
      status: "working",
      input_requests: null,
      next_poll_at: lease_until,
      lease_token,
      lease_until,
      updated_at: new Date(),
    })
    .where(
      and(
        eq(externalMcpTasks.id, row.id),
        eq(externalMcpTasks.status, "input_required"),
        eq(externalMcpTasks.updated_at, row.updated_at),
      ),
    )
    .returning();
  if (!claimed) return { kind: "stale" as const };
  return {
    kind: "claimed" as const,
    row,
    request,
    lease_token,
    execution_mode: execution.execution_mode,
  };
}

export async function restoreExternalMcpInput(
  db: Db,
  row: typeof externalMcpTasks.$inferSelect,
  lease_token: string,
): Promise<void> {
  await db
    .update(externalMcpTasks)
    .set({
      status: "input_required",
      input_requests: row.input_requests,
      lease_token: null,
      lease_until: null,
      next_poll_at: new Date(),
      updated_at: new Date(),
    })
    .where(
      and(
        eq(externalMcpTasks.id, row.id),
        eq(externalMcpTasks.tenant_id, row.tenant_id),
        eq(externalMcpTasks.status, "working"),
        eq(externalMcpTasks.lease_token, lease_token),
        isNull(externalMcpTasks.cancelled_at),
      ),
    );
}

export async function updateExternalMcpInputTask(
  db: Db,
  id: string,
  tenant_id: string,
  lease_token: string,
  values: {
    status: string;
    input_requests: unknown;
    poll_interval_ms?: number;
  },
): Promise<void> {
  await db
    .update(externalMcpTasks)
    .set({
      ...values,
      lease_token: null,
      lease_until: null,
      next_poll_at: new Date(),
      updated_at: new Date(),
    })
    .where(
      and(
        eq(externalMcpTasks.id, id),
        eq(externalMcpTasks.tenant_id, tenant_id),
        eq(externalMcpTasks.lease_token, lease_token),
        isNull(externalMcpTasks.cancelled_at),
      ),
    );
}
