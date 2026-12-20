import { and, desc, eq, gte, isNull, or } from "drizzle-orm";
import {
  conversations,
  type Db,
  deviceCommands,
  deviceRunners,
  runtimeConfigReplicas,
  taskRuns,
} from "../../db/index.ts";
import { REPLICA_LEASE_MS } from "../../runtime-config/index.ts";
import type { TakeoverTarget } from "../core/takeover-relay.ts";
import type { RunnerIdentity } from "../runner-auth.ts";

const RUNNING_HANDOVER = and(
  eq(deviceCommands.kind, "browser.handover"),
  eq(deviceCommands.state, "claimed"),
);

export async function viewerTakeover(
  db: Db,
  input: { tenant_id: string; user_id: string; conversation_id: string },
): Promise<TakeoverTarget | null> {
  const [row] = await db
    .select({ command_id: deviceCommands.id, device_id: deviceCommands.device_id })
    .from(deviceCommands)
    .innerJoin(
      deviceRunners,
      and(
        eq(deviceRunners.tenant_id, deviceCommands.tenant_id),
        eq(deviceRunners.id, deviceCommands.device_id),
        eq(deviceRunners.owner_user_id, input.user_id),
        isNull(deviceRunners.revoked_at),
      ),
    )
    .leftJoin(
      taskRuns,
      and(
        eq(taskRuns.tenant_id, deviceCommands.tenant_id),
        eq(taskRuns.id, deviceCommands.task_run_id),
      ),
    )
    .innerJoin(
      conversations,
      and(
        eq(conversations.tenant_id, deviceCommands.tenant_id),
        or(
          eq(conversations.id, deviceCommands.conversation_id),
          eq(conversations.id, taskRuns.conversation_id),
        ),
        eq(conversations.owner_id, input.user_id),
      ),
    )
    .where(
      and(
        eq(deviceCommands.tenant_id, input.tenant_id),
        eq(conversations.id, input.conversation_id),
        RUNNING_HANDOVER,
      ),
    )
    .orderBy(desc(deviceCommands.created_at))
    .limit(1);
  return row ?? null;
}

export async function runnerTakeover(
  db: Db,
  runner: Pick<RunnerIdentity, "tenant_id" | "device_id">,
  command_id: string,
): Promise<TakeoverTarget | null> {
  const [row] = await db
    .select({ command_id: deviceCommands.id, device_id: deviceCommands.device_id })
    .from(deviceCommands)
    .where(
      and(
        eq(deviceCommands.tenant_id, runner.tenant_id),
        eq(deviceCommands.device_id, runner.device_id),
        eq(deviceCommands.id, command_id),
        RUNNING_HANDOVER,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function singleEngineInstance(db: Db, now: Date): Promise<boolean> {
  // tenant-filter:exempt — replica leases are product-global runtime state.
  const live = await db
    .select({ instance_id: runtimeConfigReplicas.instance_id })
    .from(runtimeConfigReplicas)
    .where(gte(runtimeConfigReplicas.last_seen_at, new Date(now.getTime() - REPLICA_LEASE_MS)))
    .limit(2);
  return live.length <= 1;
}
