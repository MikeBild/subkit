import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { type Db, deviceCommands, deviceRunners, type Executor } from "../../db/index.ts";
import { closeDeviceCommand, openDeviceCommand } from "../channel.ts";
import { OPEN_COMMAND_STATES } from "../core/command-state.ts";
import { DEVICE_ONLINE_WINDOW_MS } from "../core/offline-policy.ts";
import { takeoverRelay } from "../takeover.ts";

export const HANDOVER_VIEW_MS = 30 * 60_000;

interface HandoverOfCall {
  readonly tenant_id: string;
  readonly device_id: string;
  readonly tool_call_id: string;
}

export async function deviceIsOnline(
  db: Db,
  device: { readonly tenant_id: string; readonly device_id: string },
): Promise<boolean> {
  const rows = await db
    .select({ id: deviceRunners.id })
    .from(deviceRunners)
    .where(
      and(
        eq(deviceRunners.tenant_id, device.tenant_id),
        eq(deviceRunners.id, device.device_id),
        isNull(deviceRunners.revoked_at),
        gt(
          deviceRunners.last_heartbeat_at,
          sql`clock_timestamp() - (${DEVICE_ONLINE_WINDOW_MS} * interval '1 millisecond')`,
        ),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function closeHandoverViews(
  db: Executor,
  handover: HandoverOfCall,
  only_command_id?: string,
): Promise<void> {
  const rows = await db
    .select()
    .from(deviceCommands)
    .where(
      and(
        eq(deviceCommands.tenant_id, handover.tenant_id),
        eq(deviceCommands.device_id, handover.device_id),
        eq(deviceCommands.step_id, handover.tool_call_id),
        eq(deviceCommands.kind, "browser.handover"),
        inArray(deviceCommands.state, [...OPEN_COMMAND_STATES]),
        ...(only_command_id ? [eq(deviceCommands.id, only_command_id)] : []),
      ),
    );
  for (const row of rows) {
    await closeDeviceCommand(db, row, "cancelled");
    takeoverRelay.end(row.id);
  }
}

export async function openHandoverView(
  db: Db,
  handover: HandoverOfCall & {
    readonly owner: { readonly kind: "task_run" | "conversation"; readonly id: string };
    readonly args: Record<string, unknown>;
    readonly now: Date;
  },
): Promise<string> {
  await closeHandoverViews(db, handover);
  const command_id = randomBytes(32).toString("hex");
  await openDeviceCommand(db, {
    command_id,
    tenant_id: handover.tenant_id,
    device_id: handover.device_id,
    execution_id: null,
    task_run_id: handover.owner.kind === "task_run" ? handover.owner.id : null,
    conversation_id: handover.owner.kind === "conversation" ? handover.owner.id : null,
    step_id: handover.tool_call_id,
    authority_id: null,
    manifest_digest: null,
    kind: "browser.handover",
    args: handover.args,
    deadline_at: new Date(handover.now.getTime() + HANDOVER_VIEW_MS),
  });
  return command_id;
}
