import { and, eq, gt, isNull, or } from "drizzle-orm";
import { type Executor, workflowExecutionAuthorities } from "../../db/index.ts";
import { boundaryEffectsOf, type ConfirmedBoundary } from "../../identity/index.ts";

export async function confirmedBoundaries(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly workflow_id: string | null;
    readonly environment: "dev" | "prod";
    readonly now?: Date;
  },
): Promise<ConfirmedBoundary[]> {
  if (!input.workflow_id) return [];
  const now = input.now ?? new Date();
  const authorities = await db
    .select({
      id: workflowExecutionAuthorities.id,
      approved_manifest: workflowExecutionAuthorities.approved_manifest,
    })
    .from(workflowExecutionAuthorities)
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, input.tenant_id),
        eq(workflowExecutionAuthorities.workflow_id, input.workflow_id),
        eq(workflowExecutionAuthorities.execution_environment, input.environment),
        isNull(workflowExecutionAuthorities.revoked_at),
        or(
          isNull(workflowExecutionAuthorities.valid_until),
          gt(workflowExecutionAuthorities.valid_until, now),
        ),
      ),
    )
    .limit(20);
  return authorities.flatMap((authority) => {
    const effects = boundaryEffectsOf(authority.approved_manifest);
    return effects ? [{ authority_id: authority.id, effects }] : [];
  });
}
