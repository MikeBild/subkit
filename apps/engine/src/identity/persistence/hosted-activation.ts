import { and, eq, isNull, sql } from "drizzle-orm";
import { type Executor, hostedTrialEntitlements } from "../../db/index.ts";

export async function claimHostedWorkspaceFirstAssistantResult(
  db: Executor,
  tenantId: string,
): Promise<boolean> {
  const [claimed] = await db
    .update(hostedTrialEntitlements)
    .set({ first_result_at: sql`now()` })
    .where(
      and(
        eq(hostedTrialEntitlements.tenant_id, tenantId),
        isNull(hostedTrialEntitlements.first_result_at),
      ),
    )
    .returning({ tenant_id: hostedTrialEntitlements.tenant_id });
  return Boolean(claimed);
}
