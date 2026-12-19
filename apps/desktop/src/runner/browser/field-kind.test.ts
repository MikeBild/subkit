import { expect, test } from "bun:test";
import { FIELD_KIND_SCRIPT, fieldKind } from "./field-kind.ts";

function ask(activeElement: unknown): unknown {
  return new Function("document", `return ${FIELD_KIND_SCRIPT}`)({ activeElement });
}
const input = (over: Record<string, unknown>) => ({ tagName: "INPUT", type: "text", ...over });

test("the page answers with the kind of the field and never with its text", () => {
  const value = "typed-secret-77";
  const answers = [
    input({ type: "password", value }),
    input({ autocomplete: "one-time-code", value }),
    input({ name: "cvc", value }),
    { tagName: "IFRAME", contentDocument: { activeElement: input({ type: "password", value }) } },
    input({ name: "q", value }),
    input({ name: "shipping", value }),
    { tagName: "DIV", isContentEditable: true, innerText: value },
    { tagName: "BODY", innerText: value },
    null,
  ].map(ask);
  expect(answers).toEqual([
    "secret",
    "secret",
    "secret",
    "secret",
    "plain",
    "plain",
    "plain",
    "unknown",
    "unknown",
  ]);
});

test("any other answer is no answer", () => {
  expect(["secret", "plain", "unknown", "x", null].map(fieldKind)).toEqual([
    "secret",
    "plain",
    null,
    null,
    null,
  ]);
});
