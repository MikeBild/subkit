import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

// The harnesses behind the suites that lost their verdict to changed screens (#1799).
const HARNESSES = [
  "qa/airtable/journey.mjs",
  "qa/exploratory/branding/journey.mjs",
  "qa/exploratory/chat-consent/journey.mjs",
  "qa/exploratory/connectors/cases.mjs",
  "qa/exploratory/conversation-workspace/history.mjs",
  "qa/exploratory/direct-skill-library/journey.mjs",
  "qa/exploratory/file-data-management/journey.mjs",
  "qa/exploratory/installed-cockpit-positive/journey.mjs",
  "qa/exploratory/keyboard-cockpit/cases.mjs",
  "qa/exploratory/knowledge-pagination.mjs",
  "qa/exploratory/operator-remediation/journey.mjs",
  "qa/exploratory/recipes-postgres/journey.mjs",
  "qa/exploratory/skill-candidate-decisions/bulk.mjs",
  "qa/lib/cockpit-screens.mjs",
  "qa/runbook-reading/journey.mjs",
  "qa/schedule-calendar/journey.mjs",
  "qa/task-budget/journey.mjs",
  "qa/task-personas/journeys.mjs",
  "qa/usage-investigation/journey.mjs",
] as const;

// Pages outside the Cockpit that the harnesses also pass through.
const SCREENS = ["apps/cockpit/src", "packages/ui/src", "apps/engine/src/http", "qa/lib"];

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /\.(tsx?|mjs)$/.test(entry.name) &&
        !/\.(test|stories)\.|fixtures/.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.endsWith("qa/lib/cockpit-screens.mjs"))
    .map((path) => readFileSync(path, "utf8"));
}

// A test ID on a screen is a literal, or a template such as `${testId}-confirm` or `usage-window-${id}`.
function screenIds(): (id: string) => boolean {
  const literals = new Set<string>();
  const templates = new Set<string>();
  for (const source of SCREENS.flatMap(sources)) {
    for (const [, literal] of source.matchAll(/["'`]([a-z][\w-]*)["'`]/g))
      if (literal) literals.add(literal);
    // `tid("kn-version", n)` joins its parts with a hyphen.
    for (const [, head] of source.matchAll(/\btid\(\s*"([a-z][\w-]*)",/g))
      if (head) templates.add(`${head}-\${part}`);
    for (const [, template] of source.matchAll(/`((?:[\w-]|\$\{[^`{}]*\})*\$\{(?:[\w-]|[^`])*?)`/g))
      if (template) templates.add(template);
  }
  const patterns = [...templates].flatMap((template) => {
    const parts = template.split(/\$\{[^}]*\}/);
    if (!parts.every((part) => /^[\w-]*$/.test(part))) return [];
    return [
      {
        match: new RegExp(`^${parts.join("(.+)")}$`),
        fixed: parts.join("").replaceAll("-", "").length,
        open: parts[0] === "",
      },
    ];
  });
  // The places in Settings keep a navigation ID that no rail or header shows.
  const places = [
    ...readFileSync(join(ROOT, "apps/cockpit/src/app/navigation.ts"), "utf8").matchAll(
      /place: "(\w+)",\s*testId: "([\w-]+)"/g,
    ),
  ];
  if (!places.length)
    throw new Error("navigation.ts names no places; adapt this test to its shape");
  const navigation = new Set(places.flatMap(([, place, id]) => (place === "settings" ? [] : [id])));
  const known = (id: string, depth = 0): boolean =>
    id.startsWith("nav-") && !navigation.has(id.replace(/-count$/, ""))
      ? false
      : literals.has(id) ||
        (depth < 3 &&
          patterns.some(({ match, fixed, open }) => {
            const extended = fixed < 3 ? null : match.exec(id);
            if (!extended) return false;
            // `${testId}-confirm` counts only when the part it extends is itself on a screen.
            return !open || known(extended[1] ?? "", depth + 1);
          }));
  return known;
}

function harnessIds(path: string): string[] {
  const source = readFileSync(join(ROOT, path), "utf8");
  const found = [
    ...source.matchAll(/getByTestId\(\s*'([a-z][\w-]*)'\s*\)/g),
    ...source.matchAll(/\btest\((?:\w+,\s*)?'([a-z][\w-]*)'\)/g),
    ...source.matchAll(/\bvisible\(\w+,\s*'([a-z][\w-]*)'\)/g),
  ];
  // `'overview-recent-' + id` stands for any one of the rows it can name.
  const rows = [
    ...source.matchAll(/(?:getByTestId\(|\btest\((?:\w+,\s*)?)\s*'([a-z][\w-]*-)'\s*\+/g),
  ];
  return [
    ...new Set([...found.map(([, id]) => id ?? ""), ...rows.map(([, prefix]) => `${prefix}0`)]),
  ].sort();
}

describe("bug #1799: journey harnesses follow today's screens", () => {
  const onScreen = screenIds();
  test.each(HARNESSES.map((path) => [path] as const))(
    "%s waits only for test IDs a screen has",
    (path) => {
      expect(harnessIds(path).filter((id) => !onScreen(id))).toEqual([]);
    },
  );

  test("an ID that no screen has is recognised as stale", () => {
    for (const id of [
      "kn-category-dispatch",
      "overview-recent-1",
      "nav-overview",
      "nav-skills-old",
    ])
      expect(onScreen(id)).toBe(false);
    for (const id of ["nav-chat", "usage-window-24h", "settings-area-nav-skills"])
      expect(onScreen(id)).toBe(true);
  });
});
