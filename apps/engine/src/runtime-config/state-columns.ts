import { eq, sql } from "drizzle-orm";
import type { Executor, Transaction } from "../db/client.ts";
import { runtimeConfigState } from "../db/schema/index.ts";
import { CONFIG_STATE_KEY, RuntimeConfigNotFoundError } from "./contracts.ts";

export const runtimeStateColumns = {
  key: runtimeConfigState.key,
  active_revision: runtimeConfigState.active_revision,
  desired_revision: runtimeConfigState.desired_revision,
  updated_at: runtimeConfigState.updated_at,
};

export async function ensureRuntimeState(db: Executor): Promise<void> {
  await db.execute(
    sql`INSERT INTO ${runtimeConfigState}(key) VALUES(${CONFIG_STATE_KEY}) ON CONFLICT(key) DO NOTHING`,
  );
}

export async function lockRuntimeConfigState(tx: Transaction) {
  // tenant-filter:exempt — writers serialize on the canonical, instance-wide revision pointer.
  const [state] = await tx
    .select(runtimeStateColumns)
    .from(runtimeConfigState)
    .where(eq(runtimeConfigState.key, CONFIG_STATE_KEY))
    .for("update");
  if (!state?.active_revision)
    throw new RuntimeConfigNotFoundError("runtime config is not initialized");
  return {
    active_revision: state.active_revision,
    saved_revision: state.desired_revision ?? state.active_revision,
  };
}
