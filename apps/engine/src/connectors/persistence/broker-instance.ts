import { eq, sql } from "drizzle-orm";
import {
  type Db,
  type Executor,
  engineSettings,
  vaultItems,
  withTenantScope,
} from "../../db/index.ts";

export const BROKER_INSTANCE_SETTING = "connectors.cloud_broker.instance";
export async function readBrokerInstanceSetting(db: Executor) {
  const [row] = await db
    .select({ value: engineSettings.value })
    .from(engineSettings)
    .where(eq(engineSettings.key, BROKER_INSTANCE_SETTING))
    .limit(1);
  return row?.value;
}

export async function writeBrokerInstanceSetting(db: Executor, stored: unknown) {
  await db
    .insert(engineSettings)
    .values({
      key: BROKER_INSTANCE_SETTING,
      value: stored,
      updated_by: null,
      updated_at: new Date(),
    })
    .onConflictDoUpdate({
      target: engineSettings.key,
      set: { value: stored, updated_by: null, updated_at: new Date() },
    });
}

export async function clearBrokerInstanceSetting(db: Executor) {
  await db.delete(engineSettings).where(eq(engineSettings.key, BROKER_INSTANCE_SETTING));
}

export async function markBrokerCredential(
  db: Db,
  tenantId: string,
  credentialId: string,
  provider: string,
): Promise<void> {
  await withTenantScope(db, tenantId, async (tx) => {
    await tx
      .update(vaultItems)
      .set({
        fields: sql`${vaultItems.fields} || ${JSON.stringify({ broker_provider: provider })}::jsonb`,
      })
      .where(eq(vaultItems.id, credentialId));
  });
}
