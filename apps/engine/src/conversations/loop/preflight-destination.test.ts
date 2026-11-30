import { expect, test } from "bun:test";
import { exampleDestinationGuidance } from "./destination-guidance.ts";

test("direct instructions and submitted business answers get the same example destination check", () => {
  expect(exampleDestinationGuidance("send to test@example.com", [])).toBe("example");
  expect(exampleDestinationGuidance("edit TODO.md", [])).toBeNull();
  expect(
    exampleDestinationGuidance(null, [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolName: "ask_user_form",
            toolCallId: "1",
            output: {
              type: "json",
              value: {
                status: "resolved",
                response: { values: { recipient: "test@example.com" } },
              },
            },
          },
        ],
      },
    ]),
  ).toBe("example");
  expect(
    exampleDestinationGuidance(null, [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolName: "call_connector",
            toolCallId: "2",
            output: {
              type: "json",
              value: {
                status: "resolved",
                response: { values: { recipient: "test@example.com" } },
              },
            },
          },
        ],
      },
    ]),
  ).toBeNull();
});

test("only a submitted destination in a business form requires a new answer", () => {
  for (const [field, expected] of [
    ["recipient", "submitted_destination"],
    ["sample_recipient", "example"],
    ["report_source", "example"],
  ] as const) {
    expect(
      exampleDestinationGuidance(null, [
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolName: "ask_user_form",
              toolCallId: "ask",
              input: { fields: [{ name: field, type: "text" }] },
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolName: "ask_user_form",
              toolCallId: "ask",
              output: {
                type: "json",
                value: {
                  status: "resolved",
                  response: { values: { [field]: "test@example.com" } },
                },
              },
            },
          ],
        },
      ]),
    ).toBe(expected);
  }
});
