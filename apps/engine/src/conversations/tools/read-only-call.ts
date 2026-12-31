import { isRetryableRead, type ReadRetryDriver } from "./call-connector-read-retry.ts";
import { getTool } from "./index.ts";

const READ_DRIVERS: ReadonlySet<string> = new Set(["http", "graphql", "s3"]);

export function toolCallOnlyReads(call: {
  tool: string;
  input: unknown;
  outcome: string | null;
  driver: string | null;
}): boolean {
  if (call.outcome === "denied" || call.outcome === "expired") return true;
  if (call.tool === "call_connector") {
    const input = (call.input ?? {}) as { method?: string; body?: unknown; allow_writes?: unknown };
    if (call.driver === "postgres") return input.allow_writes !== true;
    return (
      call.driver !== null &&
      READ_DRIVERS.has(call.driver) &&
      isRetryableRead(call.driver as ReadRetryDriver, input)
    );
  }
  const category = getTool(call.tool)?.category;
  return category === "tenant_read" || category === "draft_write";
}
