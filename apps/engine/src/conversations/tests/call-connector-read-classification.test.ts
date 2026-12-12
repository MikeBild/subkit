import { describe, expect, test } from "bun:test";
import { decideToolMode } from "../tool-policies.ts";

const CONNECTOR_ID = "11111111-1111-4111-8111-111111111111";

function taskRunMode(tool: string, input: Record<string, unknown>) {
  return decideToolMode({
    tool,
    category: "tenant_read",
    input: { connector_id: CONNECTOR_ID, ...input },
    overrides: {},
    task_run: true,
  });
}

describe("call_connector read classification in a task run", () => {
  test.each([
    ["query parameters", { method: "GET", path: "/search/issues", query: { q: "repo:o/r" } }],
    [
      "a search phrase under body.query",
      { method: "GET", path: "/search/issues", body: { query: "repo:o/r is:issue" } },
    ],
    [
      "a search phrase without a method",
      { path: "/search/issues", body: { query: "repo:o/r is:issue" } },
    ],
    [
      "a non-GraphQL body.operation",
      { method: "GET", path: "/search/issues", body: { operation: "search" } },
    ],
    ["a HEAD request", { method: "HEAD", path: "/search/issues", body: { query: "repo:o/r" } }],
  ])("a GET-style call with %s runs without a confirmation", (_label, input) => {
    expect(taskRunMode("call_connector", input).mode).toBe("no_confirm");
    expect(taskRunMode("probe_connector", input).mode).toBe("no_confirm");
  });

  test.each(["POST", "PUT", "PATCH", "DELETE"])("%s still asks before running", (method) => {
    const decision = taskRunMode("call_connector", {
      method,
      path: "/repos/o/r/issues",
      body: { query: "repo:o/r", title: "t" },
    });
    expect(decision).toEqual({ mode: "confirm_before_execution", rule: "computed_from_input" });
  });

  test("a GraphQL mutation still asks even when the method is GET or omitted", () => {
    const mutation = 'mutation { addStar(input: {starrableId: "x"}) { clientMutationId } }';
    for (const input of [
      { method: "GET", body: { query: mutation } },
      { body: { query: mutation } },
      { body: JSON.stringify({ query: mutation }) },
      { body: { operation: "mutation", query: "{ viewer { login } }" } },
    ]) {
      expect(taskRunMode("call_connector", input).mode).toBe("confirm_before_execution");
    }
  });

  test("a GraphQL document the engine cannot parse still asks", () => {
    const input = { body: { query: "mutation { broken(" } };
    expect(taskRunMode("call_connector", input).mode).toBe("confirm_before_execution");
  });

  test("a GraphQL query runs without a confirmation", () => {
    const input = { body: { query: "query { viewer { login } }" } };
    expect(taskRunMode("call_connector", input).mode).toBe("no_confirm");
  });

  test("bug #1366: a full GET response inside a task follows the read policy", () => {
    const input = { method: "GET", path: "/search/issues", response_mode: "full" };
    expect(taskRunMode("call_connector", input).mode).toBe("no_confirm");
  });
});

test("bug #1366: external full reads and task data transfers still ask", () => {
  const call = {
    tool: "call_connector",
    category: "tenant_read" as const,
    input: { connector_id: CONNECTOR_ID, method: "GET", response_mode: "full" },
    overrides: {},
  };
  expect(decideToolMode(call).mode).toBe("confirm_before_execution");
  expect(decideToolMode({ ...call, task_run: true, execution_data_transfer: true }).mode).toBe(
    "confirm_before_execution",
  );
  expect(
    decideToolMode({ ...call, task_run: true, input: { ...call.input, method: "POST" } }).mode,
  ).toBe("confirm_before_execution");
});
