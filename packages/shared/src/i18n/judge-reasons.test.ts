import { expect, test } from "bun:test";
import { judgeReason } from "./judge-reasons.ts";

test("the preview checks explain a shortfall in the workspace language (F036)", () => {
  expect(judgeReason("de", { kind: "excluded", values: ["pull_requests"] })).toBe(
    "Das Ziel schließt pull_requests aus, aber dieser Wert steht in der Vorschau.",
  );
  expect(judgeReason("en", { kind: "excluded", values: ["a", "b"] })).toBe(
    "The goal excludes a, b, but those values appear in the previewed output.",
  );
  expect(judgeReason("de", { kind: "fields", values: ["count"] })).toBe(
    "Das Ziel verlangt count, aber das fehlt in der Vorschau.",
  );
  expect(judgeReason("en", { kind: "fields", values: ["count", "title"] })).toBe(
    "The goal asks for count, title, but they are absent from the previewed output.",
  );
  expect(judgeReason("de", { kind: "format", format: "markdown_table" })).toBe(
    "Das Ziel verlangt eine Markdown-Tabelle, die Vorschau liefert aber ein anderes Format.",
  );
  expect(judgeReason("en", { kind: "format", format: "markdown_table" })).toBe(
    "The goal asks for output as a markdown table, but the previewed output is not rendered in that format.",
  );
  expect(judgeReason("de", { kind: "schema", values: ["$output.count: required"] })).toBe(
    "Das Ergebnis passt nicht zum festgelegten Ausgabeschema: $output.count: required",
  );
  expect(judgeReason("en", { kind: "schema", values: ["x", "y"] })).toBe(
    "The final output does not satisfy the declared output_schema: x; y",
  );
});
