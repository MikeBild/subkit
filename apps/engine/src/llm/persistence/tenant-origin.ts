import { eq } from "drizzle-orm";
import { type Executor, tenants } from "../../db/index.ts";

export async function tenantOrigin(
  db: Executor,
  tenantId: string,
): Promise<(typeof tenants.$inferSelect)["origin"] | null> {
  const [tenant] = await db
    .select({ origin: tenants.origin })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return tenant ? tenant.origin : null;
}
