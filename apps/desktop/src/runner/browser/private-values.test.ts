import { expect, test } from "bun:test";
import {
  fieldValues,
  HIDDEN_VALUE,
  hideEverywhere,
  hideValues,
  privateAddress,
  privateValues,
  rememberValue,
  snapshotValues,
} from "./private-values.ts";

const PAGE = [
  '- textbox "One-time code" [ref=e8]: 482913',
  '  - StaticText "482913"',
  '- textbox "Note" [ref=e10]: line one',
  "line two",
  '- StaticText "Order 482913 is ready"',
  '- button "Send" [ref=e11]',
].join("\n");

function entered(...values: string[]) {
  const known = privateValues();
  for (const value of values) rememberValue(known, value);
  return known;
}

test("codes the person typed are hidden everywhere, the rest of the page stays", () => {
  expect(hideValues(PAGE, entered("482913", "line one\nline two"))).toBe(
    [
      `- textbox "One-time code" [ref=e8]: ${HIDDEN_VALUE}`,
      `  - StaticText "${HIDDEN_VALUE}"`,
      `- textbox "Note" [ref=e10]: ${HIDDEN_VALUE}`,
      HIDDEN_VALUE,
      `- StaticText "Order ${HIDDEN_VALUE} is ready"`,
      '- button "Send" [ref=e11]',
    ].join("\n"),
  );
});

test("ordinary words are hidden where they stand alone, so results stay readable", () => {
  const page = '- button "Berlin" [ref=e1]\n- link "Hotels in Berlin" [ref=e2]';
  expect(hideValues(page, entered("Berlin"))).toBe(
    `- button "${HIDDEN_VALUE}" [ref=e1]\n- link "Hotels in Berlin" [ref=e2]`,
  );
});

test("a password of plain letters is hidden everywhere", () => {
  const known = privateValues();
  rememberValue(known, "correct horse", true);
  expect(hideValues('- StaticText "It was correct horse."', known)).not.toContain("correct horse");
});

test("titles, names, links and their encoded spellings are covered", () => {
  const output = {
    title: "me+x@example.org - Search",
    refs: { e1: { name: "Signed in as me+x@example.org" } },
    snapshot: '- link "Profile" [ref=e1, url=https://a.example/u/me%2Bx%40example.org]',
  };
  const shown = JSON.stringify(hideEverywhere(output, entered("me+x@example.org")));
  expect(shown).not.toContain("example.org");
  expect(shown).toContain("Profile");
});

test("an address loses a parameter that repeats what the person typed", () => {
  const url = "https://a.example/s?q=Berlin&page=2&user=me";
  expect(privateAddress(url, entered("Berlin"))).toBe("https://a.example/s?page=2");
  expect(privateAddress(url, privateValues())).toBe("https://a.example/s?q=Berlin&page=2");
  expect(privateAddress(null, entered("Berlin"))).toBeNull();
});

test("without values the page is unchanged", () => {
  expect(hideValues(PAGE, privateValues())).toBe(PAGE);
});

test("values come from the page's fields and from its snapshot", () => {
  expect(fieldValues('[{"value":"a","secret":true},{"value":"b"}]')).toEqual([
    { value: "a", secret: true },
    { value: "b", secret: false },
  ]);
  for (const raw of ["oops", null, '{"a":1}']) expect(fieldValues(raw)).toBeNull();
  expect(snapshotValues(PAGE)).toEqual(["482913", "line one"]);
});
