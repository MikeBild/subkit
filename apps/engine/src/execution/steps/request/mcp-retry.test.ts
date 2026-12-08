import { describe, expect, test } from "bun:test";
import type { McpInvokeResult } from "../../../connectors/drivers/mcp.ts";
import type { ConnectorResolutionSummary } from "../../types.ts";
import { runMcpWithRetry } from "./mcp-retry.ts";

const timedOut = (effect: "read" | "write"): McpInvokeResult => ({
  ok: false,
  content: { error: "Request timed out" },
  bytes: 0,
  failure: "timeout",
  effect,
  wire_method: "tools/call",
  tool_name: "acme__create_invoice",
});

function run(effect: "read" | "write", failure: McpInvokeResult["failure"] = "timeout") {
  let attempts = 0;
  const outcome = runMcpWithRetry({
    attempt: async () => {
      attempts++;
      return { ...timedOut(effect), failure };
    },
    step: { max_retries: 2, retry_backoff_ms: 0 },
    signal: new AbortController().signal,
    start: 0,
    clock: { now: () => 0 } as never,
    connector: {} as ConnectorResolutionSummary,
    operation: "tools/call",
    connector_id: "connector-1",
  });
  return outcome.then((result) => ({ result, attempts }));
}

describe("a timed-out MCP call", () => {
  test("to a write tool is not sent again and asks to check the target", async () => {
    const { result, attempts } = await run("write");
    expect(attempts).toBe(1);
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("mcp_timeout_during_write");
    expect(result.error?.message).toContain("acme__create_invoice");
    expect(result.error?.guidance).toBe(
      "Check in the target system whether the change arrived before you run it again.",
    );
  });

  test("to a read-only tool keeps its retries", async () => {
    const { result, attempts } = await run("read");
    expect(attempts).toBe(3);
    expect(result.error?.code).toBe("mcp_unavailable");
  });
});

test("a broken connection after dispatch stops write retries", async () => {
  const { attempts, result } = await run("write", "transport");
  expect(attempts).toBe(1);
  expect(result.error?.code).toBe("mcp_transport_during_write");
});

test("connection setup failures before dispatch remain retryable for writes", async () => {
  expect((await run("write", "not_connected")).attempts).toBe(3);
});

function runRateLimited(effect: "read" | "write", run_writes?: { wrote: boolean }) {
  let attempts = 0;
  const outcome = runMcpWithRetry({
    attempt: async () => {
      attempts++;
      return {
        ...timedOut(effect),
        failure: "remote_error",
        http_status: 429,
        content: { error: "Error POSTing to endpoint: Too Many Requests" },
      };
    },
    step: { max_retries: 2, retry_backoff_ms: 0 },
    ...(run_writes ? { run_writes } : {}),
    signal: new AbortController().signal,
    start: 0,
    clock: { now: () => 0 } as never,
    connector: {} as ConnectorResolutionSummary,
    operation: "tools/call",
    connector_id: "connector-1",
  });
  return outcome.then((result) => ({ result, attempts }));
}

describe("an MCP tool error that carries HTTP 429", () => {
  test("to a write tool is sent once and reported as upstream_rate_limited", async () => {
    const { result, attempts } = await runRateLimited("write");
    expect(attempts).toBe(1);
    expect(result.error?.code).toBe("upstream_rate_limited");
    expect(result.error?.message).toContain("not repeated");
    expect(result.error?.details).toEqual({ retried: false, retry_skipped: "write_not_repeated" });
  });

  test("to a read-only tool waits and tries again like an HTTP 429", async () => {
    const { result, attempts } = await runRateLimited("read");
    expect(attempts).toBe(3);
    expect(result.error?.code).toBe("upstream_rate_limited");
  });

  test("to a read-only tool after a write in the run is sent once", async () => {
    const { result, attempts } = await runRateLimited("read", { wrote: true });
    expect(attempts).toBe(1);
    expect(result.error?.details).toEqual({ retried: false, retry_skipped: "run_already_wrote" });
  });
});
