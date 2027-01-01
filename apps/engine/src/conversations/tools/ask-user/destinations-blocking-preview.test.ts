import { expect, test } from "bun:test";
import type { WorkflowDef } from "../../../workflows/types.ts";
import { destinationsBlockingPreview } from "./destination-first.ts";

const draft = (
  expression: string,
  property: Record<string, unknown> = { type: "string" },
  name = "recipient",
) =>
  ({
    name: "mail",
    input_schema: { type: "object", properties: { [name]: property }, required: [name] },
    steps: [
      { id: "build", kind: "transform", language: "javascript", expression },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://mail.example.test/send",
        body: { to: `\${input.${name}}`, text: "${scope.build.data.text}" },
      },
    ],
  }) as unknown as WorkflowDef;

test("bug #1793: a required recipient read by a transform blocks the preview until it is supplied", () => {
  const definition = draft("return { text: input.input.recipient };");
  expect(destinationsBlockingPreview(definition, {})).toEqual(["recipient"]);
  expect(destinationsBlockingPreview(definition, undefined)).toEqual(["recipient"]);
  expect(destinationsBlockingPreview(definition, { recipient: "anna@firma.de" })).toEqual([]);
});

test("a recipient only the held write uses, a default and another input never block the preview", () => {
  const reads = "return { text: input.input.recipient };";
  expect(destinationsBlockingPreview(draft("return { text: 'hi' };"), {})).toEqual([]);
  expect(
    destinationsBlockingPreview(draft(reads, { type: "string", default: "a@firma.de" }), {}),
  ).toEqual([]);
  expect(
    destinationsBlockingPreview(
      draft("return { text: input.input.city };", { type: "string" }, "city"),
      {},
    ),
  ).toEqual([]);
  expect(destinationsBlockingPreview(null, {})).toEqual([]);
});
