import { expect, test } from "bun:test";
import type { ModelMessage } from "ai";
import { exampleDestinationGuidance } from "./destination-guidance.ts";

test("a second submitted example destination is not asked for again", () => {
  const ask = (id: string): ModelMessage => ({
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolName: "ask_user_form",
        toolCallId: id,
        input: { fields: [{ name: "recipient", type: "text" }] },
      },
    ],
  });
  const answer = (id: string): ModelMessage => ({
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolName: "ask_user_form",
        toolCallId: id,
        output: {
          type: "json",
          value: { status: "resolved", response: { values: { recipient: "ops@example.com" } } },
        },
      },
    ],
  });
  expect(exampleDestinationGuidance(null, [ask("a"), answer("a")])).toBe("submitted_destination");
  expect(exampleDestinationGuidance(null, [ask("a"), answer("a"), ask("b"), answer("b")])).toBe(
    "example",
  );
});

test("a real address in a destination answer needs no new answer", () => {
  expect(exampleDestinationGuidance("schick es an me@company.de", [])).toBeNull();
});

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
