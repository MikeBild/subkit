import { expect, test } from "bun:test";
import { MCP_TASK_POLL_QUEUE, QUEUE_DEFINITIONS, QUEUE_NAMES } from "../queues.ts";

test("external MCP task polling has a durable queue registration", () => {
  expect(MCP_TASK_POLL_QUEUE).toBe("mcp.task.poll");
  expect(QUEUE_NAMES).toContain(MCP_TASK_POLL_QUEUE);
  expect(QUEUE_DEFINITIONS[MCP_TASK_POLL_QUEUE].queue.retryLimit).toBeGreaterThan(0);
});
