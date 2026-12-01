import { randomUUID } from "node:crypto";
import { ProtocolError, type Transport } from "@modelcontextprotocol/client";
import { z } from "zod";

const transportMarker = randomUUID();
const taskHandle = z.object({
  resultType: z.literal("task"),
  taskId: z.string().min(1),
  status: z.enum(["working", "input_required", "completed", "cancelled", "failed"]),
  createdAt: z.iso.datetime({ offset: true }),
  lastUpdatedAt: z.iso.datetime({ offset: true }),
  ttlMs: z.number().int().nonnegative().nullable(),
  pollIntervalMs: z.number().int().nonnegative().optional(),
});

export function receiveTaskHandles(transport: Transport) {
  const receive = transport.onmessage;
  if (!receive) return;
  transport.onmessage = (message, extra) => {
    if ("id" in message && "result" in message && message.result.resultType === "task") {
      const handle = taskHandle.safeParse(message.result);
      if (handle.success) {
        receive(
          {
            jsonrpc: "2.0",
            id: message.id,
            error: {
              code: -32099,
              message: "External MCP task accepted",
              data: { marker: transportMarker, handle: handle.data },
            },
          },
          extra,
        );
        return;
      }
    }
    receive(message, extra);
  };
}

export function receivedTaskHandle(error: unknown) {
  if (!(error instanceof ProtocolError) || error.code !== -32099) return null;
  const parsed = z
    .object({ marker: z.literal(transportMarker), handle: taskHandle })
    .safeParse(error.data);
  return parsed.success ? parsed.data.handle : null;
}
