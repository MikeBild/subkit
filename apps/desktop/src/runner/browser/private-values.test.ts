import { expect, test } from "bun:test";
import { fieldValues, HIDDEN_VALUE, hideValues, snapshotValues } from "./private-values.ts";

const PAGE = [
  '- textbox "One-time code" [ref=e8]: 482913',
  '  - StaticText "482913"',
  '- textbox "Note" [ref=e10]: line one',
  "line two",
  '- StaticText "Order 482913 is ready"',
  '- button "Send" [ref=e11]',
].join("\n");

test("values the person typed are hidden, the rest of the page stays", () => {
  const hidden = hideValues(PAGE, new Set(["482913", "line one\nline two"]));
  expect(hidden).toBe(
    [
      `- textbox "One-time code" [ref=e8]: ${HIDDEN_VALUE}`,
      `  - StaticText "${HIDDEN_VALUE}"`,
      `- textbox "Note" [ref=e10]: ${HIDDEN_VALUE}`,
      HIDDEN_VALUE,
      '- StaticText "Order 482913 is ready"',
      '- button "Send" [ref=e11]',
    ].join("\n"),
  );
});

test("without values the page is unchanged", () => {
  expect(hideValues(PAGE, new Set())).toBe(PAGE);
});

test("values come from the page's fields and from its snapshot", () => {
  expect(fieldValues('["a","b"]')).toEqual(["a", "b"]);
  expect(fieldValues("oops")).toEqual([]);
  expect(fieldValues(null)).toEqual([]);
  expect(fieldValues('{"a":1}')).toEqual([]);
  expect(snapshotValues(PAGE)).toEqual(["482913", "line one"]);
});
