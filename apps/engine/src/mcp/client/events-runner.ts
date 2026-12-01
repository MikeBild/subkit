import type { Db } from "../../db/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import {
  claimEventBinding,
  meterEventPoll,
  recordEventOnce,
  releaseEventBinding,
  settleEventBinding,
} from "../persistence/events.ts";
import { EventsPollResult, pollMcpEvents } from "./events.ts";
import { pollRemoteMcpEvents } from "./pool.ts";

export type ExternalMcpEventOccurrence = {
  eventId: string;
  name: string;
  timestamp: string;
  data: Record<string, unknown>;
};

export async function pollExternalMcpEventBinding(args: {
  db: Db;
  binding_id: string;
  tenant_id?: string;
  client?: Parameters<typeof pollMcpEvents>[0];
  authorize?: (binding: {
    id: string;
    tenant_id: string;
    connector_id: string;
    workflow_id: string;
    actor_id: string;
    actor_type: string;
  }) => Promise<void>;
  trigger: (
    event: ExternalMcpEventOccurrence,
    binding: {
      id: string;
      tenant_id: string;
      connector_id: string;
      workflow_id: string;
      actor_id: string;
      actor_type: string;
    },
  ) => Promise<void>;
}) {
  const claim = await claimEventBinding(args.db, args.binding_id, args.tenant_id);
  if (!claim) return { polled: 0, triggered: 0, claimed: false };
  const { binding, token } = claim;
  const started = Date.now();
  try {
    await args.authorize?.(binding);
    const result = args.client
      ? await pollMcpEvents(args.client, {
          name: binding.event_name,
          arguments: binding.arguments as Record<string, unknown>,
          cursor: binding.cursor,
          maxEvents: 50,
        })
      : EventsPollResult.parse(
          await pollRemoteMcpEvents({
            db: args.db,
            tenant_id: binding.tenant_id,
            connector_id: binding.connector_id,
            name: binding.event_name,
            arguments: binding.arguments as Record<string, unknown>,
            cursor: binding.cursor,
            maxEvents: 50,
            actor_id: binding.actor_id,
            requestSource: "api",
          }),
        );
    const triggered = await settleEventBinding(args.db, binding, token, result, async (tx) => {
      let triggered = 0;
      for (const event of result.events) {
        if (!(await recordEventOnce(tx, binding, event.eventId))) continue;
        await args.trigger(event, binding);
        triggered++;
      }
      return triggered;
    });
    await meterEventPoll(args.db, binding, started, "ok");
    return {
      polled: result.events.length,
      triggered,
      claimed: true,
      nextPollMs: result.nextPollMs,
      truncated: result.truncated,
    };
  } catch (error) {
    await releaseEventBinding(args.db, binding, token);
    await meterEventPoll(
      args.db,
      binding,
      started,
      "error",
      error instanceof Error ? error.message.slice(0, 512) : "event poll failed",
    ).catch((meterError) => {
      logger.warn({
        module: "external-mcp-events",
        action: "event_poll_metering_failed",
        ...errorFields(meterError),
      });
    });
    throw error;
  }
}
