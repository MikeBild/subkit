import { expect, test } from "bun:test";
import { en } from "@ui/i18n/en";
import { fitPlaceholder, placeholderChars } from "./fit-placeholder";

const subject = { name: "Google Search Console for every site", text: en.dock.placeholder };
const fallbacks = [en.dock.placeholderShort, en.dock.placeholderTiny];

test("a placeholder that fits keeps the whole name", () => {
  expect(fitPlaceholder({ subject, fallbacks, chars: 80 })).toBe(en.dock.placeholder(subject.name));
  expect(fitPlaceholder({ subject, fallbacks, chars: null })).toBe(
    en.dock.placeholder(subject.name),
  );
});

test("a long name is cut with an ellipsis inside the placeholder", () => {
  const text = fitPlaceholder({ subject, fallbacks, chars: 40 });
  expect(text.length).toBeLessThanOrEqual(40);
  expect(text).toContain("…”");
  expect(text.startsWith(en.dock.placeholder("").split("“")[0] ?? "")).toBe(true);
});

test("without room for a readable name it falls back to the short placeholder", () => {
  expect(fitPlaceholder({ subject, fallbacks, chars: 22 })).toBe(en.dock.placeholderShort);
  expect(
    fitPlaceholder({ subject: null, fallbacks: ["Long fallback text", "Short"], chars: 8 }),
  ).toBe("Short");
  expect(
    fitPlaceholder({ subject: null, fallbacks: ["Long fallback text", "Short"], chars: 30 }),
  ).toBe("Long fallback text");
});

test("a very narrow field still shows a placeholder that fits", () => {
  expect(fitPlaceholder({ subject, fallbacks, chars: 10 })).toBe(en.dock.placeholderTiny);
});

test("the character budget follows the measured width", () => {
  expect(placeholderChars(0)).toBeNull();
  expect(placeholderChars(230)).toBe(31);
});
