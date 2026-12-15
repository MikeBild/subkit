import type { Db } from "../db/index.ts";
import { externalApprovalPolicies } from "../db/schema/index.ts";

export async function allowWorkspaceEgress(db: Db, tenant_id: string): Promise<void> {
  await db
    .insert(externalApprovalPolicies)
    .values({
      tenant_id,
      revision: 1,
      rules: [
        { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
      ],
    })
    .onConflictDoNothing();
}
