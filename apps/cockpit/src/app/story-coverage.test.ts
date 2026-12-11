import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import allowed from "./story-coverage.allowed.json";

const ROOT = join(import.meta.dir, "../../../..");
const ATOMIC_LEVELS = ["atoms", "molecules", "organisms", "templates"] as const;
const CEILING = 168;

const NAMED_COMPONENT = /^export\s+(?:default\s+)?(?:function|const|class)\s+[A-Z]/m;
const EXPORT_BLOCK = /^export\s*\{([^}]*)\}/gm;

function exportsComponent(source: string): boolean {
  if (NAMED_COMPONENT.test(source)) return true;
  return [...source.matchAll(EXPORT_BLOCK)].some((block) =>
    (block[1] ?? "")
      .split(",")
      .map((name) => name.trim())
      .some((name) => /^[A-Z]/.test(name)),
  );
}

function componentFiles(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir))
    .filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(file))
    .map((file) => `${dir}/${file}`)
    .filter((file) => exportsComponent(readFileSync(join(ROOT, file), "utf8")));
}

function scope(): string[] {
  const features = readdirSync(join(ROOT, "apps/cockpit/src/features")).map(
    (feature) => `apps/cockpit/src/features/${feature}/ui`,
  );
  const levels = ATOMIC_LEVELS.map((level) => `packages/ui/src/${level}`);
  return [...levels, ...features].flatMap(componentFiles).sort();
}

const hasStory = (file: string) => existsSync(join(ROOT, file.replace(/\.tsx$/, ".stories.tsx")));

const ALLOWED = new Set<string>(allowed);

describe("every component has a story", () => {
  test("a component file in packages/ui or a feature's ui has a sibling story (except listed debt)", () => {
    const missing = scope().filter((file) => !hasStory(file) && !ALLOWED.has(file));
    expect(missing, "add a *.stories.tsx next to the component").toEqual([]);
  });

  test("every listed file still lacks its story — a covered file leaves the list", () => {
    const files = new Set(scope());
    const stale = [...ALLOWED].filter((file) => !files.has(file) || hasStory(file));
    expect(stale, "remove these entries from story-coverage.allowed.json").toEqual([]);
  });

  test("the list only shrinks", () => {
    expect(ALLOWED.size).toBeLessThanOrEqual(CEILING);
  });

  test("the scan reaches both packages/ui and the feature components", () => {
    const files = scope();
    expect(files).toContain("packages/ui/src/atoms/button.tsx");
    expect(files.some((file) => file.startsWith("apps/cockpit/src/features/"))).toBe(true);
    expect(files).not.toContain("apps/cockpit/src/features/knowledge/ui/source-facts.tsx");
  });
});
