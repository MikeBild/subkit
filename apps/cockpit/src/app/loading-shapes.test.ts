import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..");

const GENERIC = [
  "RowsSkeleton",
  "ListSkeleton",
  "ListRowsSkeleton",
  "PageSkeleton",
  "TilesSkeleton",
] as const;

function sources(): { file: string; text: string }[] {
  return ["pages", "features", "components/cockpit"].flatMap((dir) =>
    readdirSync(join(SRC, dir), { recursive: true, encoding: "utf8" })
      .filter(
        (file) => file.endsWith(".tsx") && !file.includes(".test.") && !file.includes(".stories."),
      )
      .map((file) => join(SRC, dir, file))
      .map((file) => ({ file: relative(SRC, file), text: readFileSync(file, "utf8") })),
  );
}

function dataStateElements(text: string): string[] {
  const found: string[] = [];
  let at = text.indexOf("<DataState");
  while (at !== -1) {
    let depth = 0;
    let end = at;
    for (; end < text.length; end++) {
      const char = text[end];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (depth === 0 && char === ">") break;
    }
    found.push(text.slice(at, end + 1));
    at = text.indexOf("<DataState", end);
  }
  return found;
}

describe("loading states look like the content they stand in for", () => {
  test("every loading data state passes the skeleton of its content", () => {
    const missing = sources().flatMap(({ file, text }) =>
      dataStateElements(text)
        .filter((element) => element.includes("loading") && !element.includes("skeleton="))
        .map(() => file),
    );
    expect(missing).toEqual([]);
  });

  test("no page or feature uses a generic list, row, tile or page skeleton", () => {
    const used = sources().flatMap(({ file, text }) =>
      GENERIC.filter((name) => new RegExp(`<${name}\\b`).test(text)).map(
        (name) => `${file}: ${name}`,
      ),
    );
    expect(used).toEqual([]);
  });
});
