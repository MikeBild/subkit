import { describe, expect, test } from "bun:test";
import { pageChange, readablePage, readableTree, textWindow } from "./page-window.ts";
import { successData } from "./result.ts";

const URL_ = "https://shop.example/s?k=headphones";
const BANNER = [
  '- dialog "Cookies"',
  ...Array.from({ length: 140 }, (_, i) => `  - StaticText "Partner ${i} stores information"`),
  '  - button "Reject all" [ref=e1]',
];
const PRODUCTS = Array.from({ length: 520 }, (_, i) =>
  [
    `- listitem [level=1]`,
    `  - link "Headphones model ${i}" [ref=e${i + 10}, url=https://shop.example/dp/${i}?ref=${"x".repeat(20)}]`,
    `  - StaticText "${50 + i},99 € Prime"`,
  ].join("\n"),
);
const PAGE = [...BANNER, ...PRODUCTS].join("\n");
const output = (snapshot: string, extra: Record<string, unknown> = {}) => ({
  snapshot: { snapshot },
  url: URL_,
  title: "Search",
  step: { origin: "https://shop.example" },
  ...extra,
});
const body = (value: unknown) =>
  (value as { content: string }).content.split("\n").slice(1, -1).join("\n");

describe("a long page reaches the model in parts", () => {
  test("a price is in the first part and the offsets join without a gap", () => {
    expect(PAGE.length).toBeGreaterThan(58_000);
    const parts: string[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const data = successData("browser_snapshot", output(PAGE), "c1", { offset });
      expect(JSON.stringify(data).length).toBeLessThan(60_000);
      parts.push(body(data.page));
      const next = data.more as { offset: number; continue_from: string } | undefined;
      if (next) expect(next.continue_from).toBe("c1");
      offset = next?.offset ?? null;
    }
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]).toContain("50,99 € Prime");
    expect(parts.join("")).toBe(readablePage(PAGE, URL_));
  });

  test("cuts at lines, splits only an overlong line and clamps the offset", () => {
    expect(textWindow("ab\ncd\nef", 0, 4)).toEqual({
      text: "ab\n",
      offset: 0,
      next_offset: 3,
      total: 8,
    });
    expect(textWindow("abcdef", 0, 4)).toMatchObject({ text: "abcd", next_offset: 4 });
    expect(textWindow("abc😀d", 0, 4)).toMatchObject({ text: "abc", next_offset: 3 });
    expect(textWindow("abc", 99, 4)).toMatchObject({ text: "", offset: 3, next_offset: null });
    expect(textWindow("abc", -5, 4)).toMatchObject({ text: "abc", offset: 0 });
  });

  test("extracted text and windows read on as well", () => {
    const text = Array.from({ length: 5000 }, (_, i) => `line ${i} of text`).join("\n");
    const first = successData("browser_extract", { text }, "c1");
    const { offset } = first.more as { offset: number };
    const second = successData("browser_extract", { text }, "c1", { offset });
    expect(`${body(first.page)}${body(second.page)}`).toStartWith(text.slice(0, 60_000));
    expect(readableTree({ role: "window", children: [{ role: "button", ref: "@s1:e1" }] })).toBe(
      '{"role":"window"}\n  {"role":"button","ref":"@s1:e1"}',
    );
  });
});

describe("what a page line shows", () => {
  test("links are shortened, overlong ones drop and markers disappear", () => {
    expect(
      readablePage(
        [
          '- ListMarker "• "',
          "- generic",
          '- link "A" [ref=e1, url=https://shop.example/dp/1?a=1]',
          '- link "B" [ref=e2, url=https://other.example/b]:',
          `- link "C" [ref=e3, url=https://shop.example/${"c".repeat(200)}]`,
        ].join("\n"),
        URL_,
      ),
    ).toBe(
      [
        '- link "A" [ref=e1, url=/dp/1?a=1]',
        '- link "B" [ref=e2, url=https://other.example/b]:',
        '- link "C" [ref=e3]',
      ].join("\n"),
    );
  });
});

describe("after an action", () => {
  test("the new page comes with the result", () => {
    const data = successData("browser_open", output('- button "Buy" [ref=e1]'), "c2");
    expect(data).toMatchObject({ done: true, snapshot_id: "c2" });
    expect(body(data.page)).toBe('- button "Buy" [ref=e1]');
    expect(JSON.stringify(data.address)).toContain("shop.example/s");
  });

  test("a new page is read far enough to get past long menus", () => {
    const menu = Array.from({ length: 400 }, (_, i) => `- option "Department ${i}" [ref=m${i}]`);
    const page = [...menu, '- StaticText "23,90 € Prime"'].join("\n");
    expect(page.length).toBeGreaterThan(10_000);
    const before = output("- text", { url: "https://shop.example/" });
    for (const view of [{}, { before }])
      expect(body(successData("browser_open", output(page), "c2", view).page)).toContain("23,90 €");
  });

  test("the same address returns only the changed lines", () => {
    const before = ['- heading "List" [ref=e1]', ...PRODUCTS.slice(0, 20)].join("\n");
    const after = `${before}\n- StaticText "Added to cart"`;
    const data = successData("browser_press", output(after), "c3", { before: output(before) });
    expect(body(data.changes)).toBe('- StaticText "Added to cart"');
    expect(data.page).toBeUndefined();
    expect(pageChange("a\na\nb", "a\nc")).toEqual({
      added: "c",
      added_lines: 1,
      removed_lines: 2,
    });
  });

  test("no change, another address and a blocked page are named", () => {
    const same = output('- button "Buy" [ref=e1]');
    expect(successData("browser_press", same, "c4", { before: same })).toMatchObject({
      unchanged: true,
    });
    const elsewhere = successData("browser_press", same, "c5", {
      before: output('- button "Buy" [ref=e1]', { url: "https://shop.example/other" }),
    });
    expect(elsewhere.unchanged).toBeUndefined();
    expect(elsewhere.page).toBeDefined();
    const blocked = successData("browser_open", output("- text", { blocked: "captcha" }), "c6");
    expect(blocked).toMatchObject({ blocked: "captcha" });
    expect(String(blocked.hint)).toContain("Do not repeat");
  });

  test("an older desktop without a page keeps the short answer", () => {
    expect(successData("browser_press", { step: { origin: "o" } }, "c7")).toEqual({
      done: true,
      origin: "o",
    });
  });
});
