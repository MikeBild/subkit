import { createHash } from "node:crypto";
import { ProtocolError, type Server } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import {
  type ExecutionStatus,
  findVisibleExecution,
  isTerminalExecutionStatus,
} from "../../execution/index.ts";
import { can } from "../../rbac/index.ts";

import { now } from "../../utils/index.ts";

const NAME = "execution.finished";
const argsSchema = z.strictObject({ executionId: z.uuid() });
const descriptor = {
  name: NAME,
  description: "Reports the final status of one workflow execution visible to the caller.",
  inputSchema: z.toJSONSchema(argsSchema),
  payloadSchema: z.toJSONSchema(z.object({ executionId: z.uuid(), status: z.string() })),
  delivery: ["poll"],
};

export function pollExecutionEvent(
  run: { id: string; status: ExecutionStatus; finished_at: Date | null },
  key: string,
  previous: string | null,
  maxAgeMs?: number,
) {
  const terminal = isTerminalExecutionStatus(run.status) && run.finished_at !== null;
  const waiting = `${key}.0`;
  const done = `${key}.1`;
  if (previous !== null && previous !== waiting && previous !== done) {
    throw new ProtocolError(-32602, "The cursor belongs to a different subscription.");
  }
  const unseen = terminal && previous === waiting;
  const truncated =
    unseen && maxAgeMs !== undefined && now() - run.finished_at!.getTime() > maxAgeMs;
  const events =
    unseen && !truncated
      ? [
          {
            eventId: `${NAME}/${run.id}`,
            name: NAME,
            timestamp: run.finished_at!.toISOString(),
            data: { executionId: run.id, status: run.status },
          },
        ]
      : [];
  return {
    resultType: "complete",
    events,
    cursor: terminal ? done : waiting,
    truncated,
    hasMore: false,
    nextPollMs: 5000,
  };
}

export function registerExecutionEvents(
  server: Server,
  db: Db,
  principal: ResolvedPrincipal,
): void {
  server.registerCapabilities({ extensions: { "io.modelcontextprotocol/events": {} } });
  server.setRequestHandler(
    "events/list",
    {
      params: z.object({ cursor: z.string().optional() }),
      result: z.unknown(),
    },
    async ({ cursor }) => {
      if (cursor !== undefined) throw new ProtocolError(-32602, "Unknown events/list cursor.");
      const access = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "execution:read",
        quiet: true,
      });
      return { resultType: "complete", events: access.allow ? [descriptor] : [] };
    },
  );
  server.setRequestHandler(
    "events/poll",
    {
      params: z.object({
        name: z.string(),
        arguments: z.unknown(),
        cursor: z.string().nullable(),
        maxAgeMs: z.number().int().nonnegative().optional(),
        maxEvents: z.number().int().positive().optional(),
      }),
      result: z.unknown(),
    },
    async (params) => {
      if (params.name !== NAME)
        throw new ProtocolError(-32023, "Unknown event type.", { kind: "event" });
      const parsed = argsSchema.safeParse(params.arguments);
      if (!parsed.success) throw new ProtocolError(-32602, "A valid executionId is required.");
      const id = parsed.data.executionId;
      const access = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "execution:read",
        resource: { type: "execution", id },
      });
      const row =
        access.allow && (await findVisibleExecution(db, principal.tenant_id, id, principal));
      if (!row) throw new ProtocolError(-32024, "Execution unavailable for this caller.");
      const key = createHash("sha256")
        .update(JSON.stringify([NAME, principal.tenant_id, principal.id, id]))
        .digest("base64url");
      return pollExecutionEvent(row, key, params.cursor, params.maxAgeMs);
    },
  );
}
