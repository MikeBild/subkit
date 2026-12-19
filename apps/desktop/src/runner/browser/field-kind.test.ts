import { expect, test } from "bun:test";
import { FOCUSED_FIELD_SCRIPT, focusedField } from "./field-kind.ts";

const VALUE = "typed-secret-77";
const input = (over: Record<string, unknown> = {}) => ({
  tagName: "INPUT",
  type: "text",
  value: VALUE,
  ...over,
});

function ask(activeElement: unknown, before: unknown[] = []): string {
  const root = { activeElement, querySelectorAll: () => [...before, activeElement] };
  return new Function("document", `return ${FOCUSED_FIELD_SCRIPT}`)(root);
}

test("the page answers with the kind, the place and the length, never with the text", () => {
  const inner = input({ type: "password" });
  const frame = {
    tagName: "IFRAME",
    contentDocument: { activeElement: inner, querySelectorAll: () => [inner] },
  };
  const answer = ask(input({ type: "password" }), [{}, {}]);
  expect(answer).not.toContain(VALUE);
  expect(focusedField(answer)).toEqual({ secret: true, place: "2", length: 15 });
  expect(focusedField(ask(frame))).toEqual({ secret: true, place: "0.0", length: 15 });
  expect(focusedField(ask({ tagName: "DIV", isContentEditable: true }))).toEqual({
    secret: false,
    place: "0",
    length: -1,
  });
  for (const nothing of [{ tagName: "BODY" }, null]) expect(focusedField(ask(nothing))).toBeNull();
});

test.each([
  "cvc",
  "user_pass",
  "userPin",
  "otpCode",
  "recoveryKey",
  "cc-number",
  "tan",
  "seedPhrase",
  "geheimzahl",
  "mfa_code",
  "verificationCode",
  "api_token",
])("a text field called %s holds a secret", (name) =>
  expect(focusedField(ask(input({ name })))?.secret).toBe(true),
);

test.each(["q", "shipping", "company", "compass", "standard", "importance"])(
  "a text field called %s does not",
  (name) => expect(focusedField(ask(input({ name })))?.secret).toBe(false),
);

test("any other answer is no answer", () => {
  for (const raw of ["oops", null, "null", '{"secret":true}']) expect(focusedField(raw)).toBeNull();
});
