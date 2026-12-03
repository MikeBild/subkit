import { expect, test } from "bun:test";
import {
  approvalInputs,
  isEnvironmentBoundTool,
  isExternalRequestTool,
} from "../approval-action.ts";
import { ARGS_CONFIRM_ID_KEY, ARGS_CONFIRM_KEY } from "../policy.ts";

test("only identifying inputs are shown; paths, SQL, bodies and secrets are only counted", () => {
  expect(
    approvalInputs({
      id: "00000000-0000-4000-8000-000000000001",
      connector_slug: "finanz-mail",
      version: 3,
      path: "/hooks?sig=private-signature",
      sql: "delete from ledger",
      body: { text: "hello" },
      api_token: "private-token",
      note: "free text",
      [ARGS_CONFIRM_KEY]: true,
      [ARGS_CONFIRM_ID_KEY]: "confirm-id",
    }),
  ).toEqual({
    inputs: [
      { key: "id", value: "00000000-0000-4000-8000-000000000001" },
      { key: "connector_slug", value: "finanz-mail" },
      { key: "version", value: "3" },
    ],
    omitted_inputs: 5,
  });
});

test("connector calls and external MCP tools are external requests bound to an environment", () => {
  for (const tool of ["call_connector", "probe_connector", "mcp_finanz-mail__send_mail"]) {
    expect(isExternalRequestTool(tool)).toBe(true);
    expect(isEnvironmentBoundTool(tool)).toBe(true);
  }
  expect(isEnvironmentBoundTool("wf_morning-digest")).toBe(true);
  for (const tool of ["delete_connector", "save_task", "update_workflow", "mcp_tool_without_sep"]) {
    expect(isExternalRequestTool(tool)).toBe(false);
    expect(isEnvironmentBoundTool(tool)).toBe(false);
  }
});
