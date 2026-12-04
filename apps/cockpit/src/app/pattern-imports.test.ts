import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..");

type Rule = "heading" | "pre" | "dl" | "sheet-content" | "max-w";

const RULES: Record<Rule, RegExp> = {
  heading: /<h[123][\s>]/,
  pre: /<pre[\s>]/,
  dl: /<dl[\s>]/,
  "sheet-content": /\bSheetContent\b/,
  "max-w": /\bmax-w-/,
};

function scopedFiles(): string[] {
  const pages = readdirSync(join(SRC, "pages"), { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        file.endsWith(".tsx") && !file.includes(".test.") && !file.endsWith("-fixtures.tsx"),
    )
    .map((file) => join(SRC, "pages", file));
  const features = readdirSync(join(SRC, "features"), { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        file.endsWith(".tsx") && !file.includes(".test.") && !file.endsWith("-fixtures.tsx"),
    )
    .map((file) => join(SRC, "features", file));
  const cockpit = readdirSync(join(SRC, "components/cockpit"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .filter((entry) => !entry.name.includes(".test.") && !entry.name.endsWith("-fixtures.tsx"))
    .map((entry) => join(SRC, "components/cockpit", entry.name));
  return [...pages, ...features, ...cockpit].sort();
}

function violations(): Record<string, Rule[]> {
  const found: Record<string, Rule[]> = {};
  for (const file of scopedFiles()) {
    const source = readFileSync(file, "utf8");
    const broken = (Object.keys(RULES) as Rule[]).filter((rule) => RULES[rule].test(source));
    if (broken.length > 0) found[relative(SRC, file)] = broken;
  }
  return found;
}

const ALLOWED: Record<string, readonly Rule[]> = {
  "features/feedback/feedback-dialog.tsx": ["max-w"],
  "features/decisions/ui/decision-card.tsx": ["heading", "max-w"],
  "features/workflows/ui/diff-card.tsx": ["pre"],
  "features/decisions/ui/inbound-hook-review-card.tsx": ["heading"],
  "features/workflows/ui/schedule-review-card.tsx": ["heading"],
  "components/cockpit/table-columns.tsx": ["max-w"],
};

const CEILING = 6;

function listed(file: string, rule: Rule): boolean {
  return ALLOWED[file]?.includes(rule) ?? false;
}

describe("pages compose the pattern set", () => {
  test("no file breaks a rule it is not listed for", () => {
    const found = violations();
    const unlisted = Object.entries(found).flatMap(([file, rules]) =>
      rules.filter((rule) => !listed(file, rule)).map((rule) => `${file}: ${rule}`),
    );
    expect(unlisted, "use the pattern from components/cockpit/patterns instead").toEqual([]);
  });

  test("every listed violation still exists — a fixed file leaves the list", () => {
    const found = violations();
    const stale = [
      ...Object.entries(ALLOWED).flatMap(([file, rules]) =>
        rules.filter((rule) => !found[file]?.includes(rule)).map((rule) => `${file}: ${rule}`),
      ),
    ];
    expect(stale, "remove these entries from ALLOWED").toEqual([]);
  });

  test("the lists only shrink", () => {
    expect(Object.keys(ALLOWED).length).toBeLessThanOrEqual(CEILING);
  });

  test("the rules reach the files they are meant for", () => {
    const files = scopedFiles().map((file) => relative(SRC, file));
    expect(files).toContain("pages/catalog.tsx");
    expect(files).toContain("features/workflows/ui/workflow-page.tsx");
    expect(files.some((file) => file.includes("/patterns/"))).toBe(false);
  });
});

function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(SRC, file))
    .sort();
}

/* Calm UI R2: four type roles carry the interface, so no component picks its own size, line
   height or letter spacing. A variant prefix (`sm:text-[..]`) counts as well. */
const ARBITRARY_TYPE = /(?<![\w-])(?:text|leading|tracking)-\[[^\]]+\]/g;

/* Stylesheets enter through the app's entry points only; a feature styles itself with the
   shared tokens and utilities, never with a stylesheet of its own. */
const STYLE_ENTRIES = ["main.tsx", "mcp-execution-result.tsx"];
const CSS_IMPORT = /^\s*import\s+(?:[^;]*?\sfrom\s+)?["'][^"']+\.css["']/m;

describe("Calm UI R2: type roles", () => {
  test("no arbitrary text, leading or tracking value anywhere in the Cockpit source", () => {
    const found = sourceFiles().flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(ARBITRARY_TYPE)].map(
        (match) => `${relative(SRC, file)}: ${match[0]}`,
      ),
    );
    expect(found, "use text-xs/sm/base/2xl and the leading/tracking scale").toEqual([]);
  });

  test("the ban catches a size behind a variant prefix and leaves other arbitrary values alone", () => {
    const hits = (value: string) => [...value.matchAll(ARBITRARY_TYPE)].map((match) => match[0]);
    expect(hits('className="sm:text-[13px] leading-[18px]"')).toEqual([
      "text-[13px]",
      "leading-[18px]",
    ]);
    expect(hits('className="tracking-[-0.02em] max-w-[60%] [overflow-wrap:anywhere]"')).toEqual([
      "tracking-[-0.02em]",
    ]);
    expect(hits('className="text-xs leading-4 tracking-tight"')).toEqual([]);
  });
});

describe("Calm UI R1: no feature stylesheets", () => {
  test("only the entry points import a stylesheet", () => {
    const importers = sourceFiles()
      .filter((file) => CSS_IMPORT.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC, file))
      .sort();
    expect(importers).toEqual([...STYLE_ENTRIES].sort());
  });

  test("no feature, page or component keeps a stylesheet of its own", () => {
    const sheets = ["features", "pages", "components"].flatMap((dir) =>
      readdirSync(join(SRC, dir), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".css"))
        .map((file) => `${dir}/${file}`),
    );
    expect(sheets).toEqual([]);
  });
});
