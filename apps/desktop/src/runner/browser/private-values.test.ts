import { expect, test } from "bun:test";
import { HIDDEN_VALUE } from "@shared/device/hidden-value.ts";
import {
  fieldValues,
  hideEverywhere,
  hideValues,
  privateAddress,
  privateValues,
  rememberField,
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

test("addresses, numbers and user names are hidden in any spelling", () => {
  const known = entered("Me@Example.org", "01701234567", "jo.doe");
  const shown = hideValues(
    '- StaticText "me@example.org, 0170 1234567, @jo.doe, 2026"\n- button "Send" [ref=e1]',
    known,
  );
  expect(shown).toBe(
    `- StaticText "${HIDDEN_VALUE}, ${HIDDEN_VALUE}, @${HIDDEN_VALUE}, 2026"\n- button "Send" [ref=e1]`,
  );
});

test("a card code is hidden as a word, and prices keep their digits", () => {
  const known = privateValues();
  rememberValue(known, "123", true);
  expect(hideValues('- StaticText "Code 123 wrong, 1234 left" [ref=e123]', known)).toBe(
    `- StaticText "Code ${HIDDEN_VALUE} wrong, 1234 left" [ref=e123]`,
  );
});

test("one-digit code boxes and words of the snapshot itself leave the page usable", () => {
  const known = privateValues();
  for (const value of ["4", "8", "2", "e", "n", "button", "person", "ref="])
    rememberValue(known, value, true);
  const page = '- textbox "Digit 1" [ref=e4]: 4\n- button "Send" [ref=e8]';
  const shown = hideValues(page, known);
  expect(shown).toBe(`- textbox "Digit 1" [ref=e4]: ${HIDDEN_VALUE}\n- button "Send" [ref=e8]`);
  expect(hideValues(shown, known)).toBe(shown);
  expect(hideEverywhere({ e8: { role: "button", name: "button" } }, known)).toEqual({
    e8: { role: "button", name: HIDDEN_VALUE },
  });
});

test("text over several lines is hidden in its own child line too", () => {
  const known = entered("Dear Anna\nplease cancel it");
  const page =
    '- textbox "Message" [ref=e1]: Dear Anna\n  - StaticText "Dear Anna\\nplease cancel it"';
  expect(hideValues(page, known)).not.toContain("Anna");
});

test("numbers and accounts are hidden however they are grouped", () => {
  const known = entered("482913", "01701234567", "DE02120300000000202051");
  const shown = hideValues("482 913, +49 170 1234567, DE02 1203 0000 0000 2020 51, 4829130", known);
  expect(shown).toBe(`${HIDDEN_VALUE}, +49 ${HIDDEN_VALUE}, ${HIDDEN_VALUE}, 4829130`);
});

test("fields full of text never stop SubKit from reading the page", () => {
  const known = privateValues();
  rememberValue(known, `x-${"y".repeat(200_000)}`, true);
  for (let i = 0; i < 400; i += 1) rememberValue(known, `${i}-${"z".repeat(280)}`);
  const line = '- button "Send" [ref=e1]';
  expect(hideValues(`${line}\n399-${"z".repeat(280)}!`, known)).toBe(`${line}\n${HIDDEN_VALUE}!`);
});

test("a value learned later is hidden from then on", () => {
  const known = entered("first-1");
  expect(hideValues("a first-1, second-2", known)).toContain("second-2");
  rememberValue(known, "second-2");
  expect(hideValues("a first-1, second-2", known)).toBe(`a ${HIDDEN_VALUE}, ${HIDDEN_VALUE}`);
});

test("a number typed with its country code is hidden in the national spelling", () => {
  for (const typed of ["+49 170 1234567", "0049 170 1234567"])
    expect(hideValues("0170 1234567, +49 170 1234567", entered(typed))).not.toContain("1234567");
});

test("a field with thousands of lines hides the first ones everywhere and all where they stand alone", () => {
  const known = privateValues();
  const lines = Array.from({ length: 2_000 }, (_, i) => `row ${i}@x`);
  rememberField(known, { value: lines.join("\n"), secret: false });
  expect(known.everywhere.size).toBe(300);
  expect(hideValues('- StaticText "row 1999@x"', known)).toBe(`- StaticText "${HIDDEN_VALUE}"`);
});

test("a password is hidden everywhere however much text the other fields hold", () => {
  const known = privateValues();
  for (const name of ["a", "b"])
    rememberField(known, {
      value: Array.from({ length: 300 }, (_, row) => `row ${name}${row}@x`).join("\n"),
      secret: false,
    });
  rememberField(known, { value: "correct-horse-1", secret: true });
  expect(hideValues("Your password correct-horse-1 is weak", known)).not.toContain("correct-horse");
});

test("a number typed with 00 is hidden in its spelling with a plus", () => {
  const known = privateValues();
  rememberValue(known, "0049 170 1234567");
  expect(hideValues("Call +491701234567 now", known)).not.toContain("1234567");
});

test("a page full of long secret fields cannot make hiding slow", () => {
  const known = privateValues();
  rememberField(known, { value: "correct-horse-1", secret: true });
  for (let i = 0; i < 200; i += 1)
    rememberField(known, { value: `${"a".repeat(1_990)}${i}`, secret: true });
  expect([...known.everywhere].join("").length).toBeLessThanOrEqual(20_000);
  expect(hideValues("Your password correct-horse-1 is weak", known)).not.toContain("correct-horse");
  expect(known.alone.size).toBe(201);
});
