import type { Job, PgBoss } from "pg-boss";
import type { ChatAdapterRegistry } from "../../chat/registry.ts";
import type { Db } from "../../db/client.ts";
import { errorFields, log, logger } from "../../logging/index.ts";
import type { AdapterResolver } from "../../notifications/service.ts";
import {
  EVENT_FANOUT_QUEUE,
  fanoutEventRow,
  makeRegistryAdapterResolver,
  type NotificationRedeliveryJob,
  redeliverNotification,
} from "../../webhooks/outbound/fanout.ts";
import { withJobContext } from "../job-context.ts";

export { EVENT_FANOUT_QUEUE };

type EventFanoutJob = { event_row_id: number } | NotificationRedeliveryJob;

function eventIdOf(job: EventFanoutJob): number {
  return "event_row_id" in job ? job.event_row_id : job.notification_event_id;
}

interface RegisterEventFanoutOptions {
  boss: PgBoss;
  db: Db;
  chatRegistry?: ChatAdapterRegistry;
}

export async function registerEventFanoutHandler(
  opts: RegisterEventFanoutOptions,
): Promise<string> {
  const { boss, db } = opts;
  const resolver: AdapterResolver | undefined = opts.chatRegistry
    ? makeRegistryAdapterResolver(opts.chatRegistry)
    : undefined;
  const workerId = await boss.work<EventFanoutJob>(
    EVENT_FANOUT_QUEUE,
    { batchSize: 1, pollingIntervalSeconds: 1 },
    async (jobs: Job<EventFanoutJob>[]) => {
      for (const j of jobs) {
        await withJobContext(j.data, async () => {
          const started = Date.now();
          try {
            const opts = resolver ? { notificationAdapterResolver: resolver } : {};
            if ("event_row_id" in j.data) await fanoutEventRow(db, boss, j.data.event_row_id, opts);
            else await redeliverNotification(db, boss, j.data, opts);
            log.queue.job.completed({
              msg: "event.fanout job completed",
              queue: EVENT_FANOUT_QUEUE,
              job_id: j.id,
              event_row_id: eventIdOf(j.data),
              duration_ms: Date.now() - started,
            });
          } catch (err) {
            log.queue.job.failed({
              msg: "event.fanout job failed",
              queue: EVENT_FANOUT_QUEUE,
              job_id: j.id,
              event_row_id: eventIdOf(j.data),
              ...errorFields(err),
              duration_ms: Date.now() - started,
            });
            logger.error({
              module: "webhooks.outbound",
              action: "fanout.handler_error",
              msg: "event.fanout handler threw",
              ...errorFields(err),
            });
            throw err;
          }
        });
      }
    },
  );
  logger.info({
    module: "webhooks.outbound",
    action: "worker.registered",
    msg: "event.fanout worker registered",
    worker_id: workerId,
  });
  return workerId;
}
