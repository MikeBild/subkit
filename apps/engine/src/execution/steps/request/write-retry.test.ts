import { describe, expect, test } from "bun:test";
import { requestApprovalOperation } from "./side-effects.ts";
import {
  graphqlOperationOf,
  notRepeatedError,
  pickRetrySkipFacts,
  requestIsWrite,
  retrySkip,
  stepLeavesRunWritten,
  writeConnectionError,
} from "./write-retry.ts";

describe("graphqlOperationOf", () => {
  test("reads a shorthand or named query as a query", () => {
    expect(graphqlOperationOf("{ items { id } }")).toBe("query");
    expect(graphqlOperationOf("query List { items { id } }")).toBe("query");
  });

  test("treats a mutation and an unreadable document as a mutation", () => {
    expect(graphqlOperationOf('mutation { placeOrder(sku: "A-1") { id } }')).toBe("mutation");
    expect(graphqlOperationOf("not graphql {")).toBe("mutation");
    expect(graphqlOperationOf(null)).toBe("mutation");
  });

  test("approvals classify the GraphQL step with the same helper", () => {
    const step = {
      kind: "request",
      id: "gql",
      method: "POST",
      graphql: { query: "not graphql {" },
    } as Parameters<typeof requestApprovalOperation>[0];
    expect(requestApprovalOperation(step).driver_operation).toBe("mutation");
  });
});

describe("requestIsWrite", () => {
  test("a non-idempotent method that is not retry safe is a write", () => {
    expect(requestIsWrite("POST", false)).toBe(true);
    expect(requestIsWrite("DELETE", false)).toBe(true);
  });

  test("an idempotent method or a retry-safe request is a read", () => {
    expect(requestIsWrite("GET", false)).toBe(false);
    expect(requestIsWrite("POST", true)).toBe(false);
  });
});

describe("retrySkip", () => {
  test("a write is never repeated", () => {
    expect(retrySkip(true, undefined)).toBe("write_not_repeated");
  });

  test("a read is not repeated once the run wrote", () => {
    expect(retrySkip(false, { wrote: true })).toBe("run_already_wrote");
    expect(retrySkip(false, { wrote: false })).toBeNull();
    expect(retrySkip(false, undefined)).toBeNull();
  });
});

describe("notRepeatedError", () => {
  test("names the reason code and carries retried: false", () => {
    const err = notRepeatedError({ skip: "write_not_repeated", status: 429, rate_limited: true });
    expect(err.cause_kind).toBe("upstream_rate_limited");
    expect(err.message).toContain("not repeated");
    expect(pickRetrySkipFacts(err)).toEqual({
      retried: false,
      retry_skipped: "write_not_repeated",
    });
    expect(
      notRepeatedError({ skip: "run_already_wrote", status: 503, rate_limited: false }).cause_kind,
    ).toBe("http_5xx");
  });

  test("other errors carry no retry facts", () => {
    expect(pickRetrySkipFacts(new Error("x"))).toBeNull();
    expect(pickRetrySkipFacts({ meta: { retry: { retried: true } } })).toBeNull();
  });
});

describe("writeConnectionError", () => {
  const retry = { retried: false, retry_skipped: "write_not_repeated" };

  test("a lost connection says the write may have arrived and keeps the cause", () => {
    const err = writeConnectionError({ message: "The socket was closed.", code: "ECONNRESET" });
    expect(err.cause_kind).toBe("connection");
    expect(err.message).toContain("(The socket was closed). It may have reached the target");
    expect(pickRetrySkipFacts(err)).toMatchObject(retry);
  });

  test("a request SubKit blocked keeps its reason and does not claim it may have arrived", () => {
    const err = writeConnectionError({
      message: "private_ip_blocked: 10.0.0.1",
      code: "egress_blocked",
    });
    expect(err.message).toBe("private_ip_blocked: 10.0.0.1");
    expect(pickRetrySkipFacts(err)).toMatchObject(retry);
  });

  test("an error without a message has no empty cause", () => {
    expect(writeConnectionError({}).message).toStartWith(
      "The connection failed while sending a change. It may",
    );
  });
});

describe("stepLeavesRunWritten", () => {
  const failed = (code: string, upstream_status?: number) => ({
    status: "failed" as const,
    error: { code, message: code, ...(upstream_status ? { upstream_status } : {}) },
  });

  test("a completed write marks the run", () => {
    expect(stepLeavesRunWritten(["write"], { status: "succeeded" })).toBe(true);
  });

  test("a write with an unclear outcome marks the run", () => {
    expect(stepLeavesRunWritten(["write"], failed("http_5xx", 503))).toBe(true);
    expect(stepLeavesRunWritten(["write"], failed("connection"))).toBe(true);
    expect(stepLeavesRunWritten(["write"], { status: "timed_out", error: null })).toBe(true);
  });

  test("a write the provider clearly refused does not mark the run", () => {
    expect(stepLeavesRunWritten(["write"], failed("upstream_rate_limited", 429))).toBe(false);
    expect(stepLeavesRunWritten(["write"], failed("http_4xx", 422))).toBe(false);
    expect(stepLeavesRunWritten(["write"], failed("authority_invalid"))).toBe(false);
  });

  test("reads and held writes do not mark the run", () => {
    expect(stepLeavesRunWritten(["read"], { status: "succeeded" })).toBe(false);
    expect(stepLeavesRunWritten([], { status: "succeeded" })).toBe(false);
    expect(stepLeavesRunWritten(["write"], { status: "succeeded", held: true })).toBe(false);
  });
});
