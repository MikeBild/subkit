import { expect, test } from "bun:test";
import { mcpTaskForm } from "./external-mcp-task-input";

test("maps supported MCP form schemas in the declared question order", () => {
  const form = mcpTaskForm(
    {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Choose the deployment",
        requestedSchema: {
          type: "object",
          required: ["environment", "approved"],
          properties: {
            environment: {
              type: "string",
              title: "Environment",
              enum: ["test", "live"],
              enumNames: ["Test", "Production"],
            },
            retries: { type: "integer", title: "Retries", default: 2 },
            approved: { type: "boolean", title: "Approved" },
          },
        },
      },
    },
    "request-1",
  );

  expect(form).toMatchObject({ id: "request-1", question: "Choose the deployment" });
  expect(form?.fields).toEqual([
    {
      name: "environment",
      label: "Environment",
      type: "select",
      options: [
        { value: "test", label: "Test" },
        { value: "live", label: "Production" },
      ],
      required: true,
    },
    { name: "retries", label: "Retries", type: "number", default: 2, required: false },
    { name: "approved", label: "Approved", type: "boolean", required: true },
  ]);
});

test("keeps JSON fallback for unsupported or malformed schemas", () => {
  expect(
    mcpTaskForm(
      {
        method: "elicitation/create",
        params: {
          message: "Attach data",
          requestedSchema: { type: "object", properties: { data: { type: "array" } } },
        },
      },
      "request-1",
    ),
  ).toBeNull();
  expect(
    mcpTaskForm(
      {
        method: "elicitation/create",
        params: {
          message: "Pick one",
          requestedSchema: {
            type: "object",
            properties: { option: { type: "string", enum: ["a"] } },
          },
        },
      },
      "request-1",
    ),
  ).toBeNull();
});
