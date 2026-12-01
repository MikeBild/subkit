import { z } from "zod";

type EventsClient = {
  request(request: { method: string; params?: unknown }, schema: unknown): Promise<unknown>;
};

const occurrence = z.object({
  eventId: z.string().min(1),
  name: z.string().min(1),
  timestamp: z.string().datetime(),
  data: z.record(z.string(), z.unknown()),
});
export const EventsListResult = z.object({
  resultType: z.literal("complete").default("complete"),
  events: z.array(
    z.object({
      name: z.string().min(1),
      description: z.string(),
      delivery: z.array(z.enum(["poll", "push", "webhook"])).min(1),
      inputSchema: z.record(z.string(), z.unknown()),
      payloadSchema: z.record(z.string(), z.unknown()),
    }),
  ),
  nextCursor: z.string().optional(),
});
export const EventsPollResult = z.object({
  resultType: z.literal("complete").default("complete"),
  events: z.array(occurrence),
  cursor: z.string().nullable(),
  truncated: z.boolean(),
  hasMore: z.boolean(),
  nextPollMs: z.number().int().positive(),
});
export async function listMcpEvents(client: EventsClient, cursor?: string) {
  return EventsListResult.parse(
    await client.request(
      { method: "events/list", params: cursor ? { cursor } : {} },
      EventsListResult,
    ),
  );
}
export async function pollMcpEvents(
  client: EventsClient,
  input: {
    name: string;
    arguments: Record<string, unknown>;
    cursor: string | null;
    maxAgeMs?: number;
    maxEvents?: number;
  },
) {
  return EventsPollResult.parse(
    await client.request({ method: "events/poll", params: input }, EventsPollResult),
  );
}
