export const FEATURE_ID = /^[A-Z][A-Z0-9]{0,9}-\d{1,5}$/;

export const REQUIRED_SECTIONS = [
  "User stories",
  "Acceptance criteria",
  "Edge cases",
  "Out of scope",
] as const;
export const PLACEHOLDER =
  /^\s*[-*]\s+(\[ \]\s*)?(AC-\d+:\s*)?(…|\.\.\.)\s*$|<Feature name>|<role>|<action>|<benefit>|<decision>|<reason>|\bPROJ-X\b|\bTODO\b|\bTBD\b/;
export const VAGUE =
  /\b(fast|faster|quick|quickly|slow|intuitive|intuitively|robust|easy|easily|user[- ]friendly|simple|simply|nice|good|properly|appropriate|appropriately|reasonable|seamless|seamlessly|efficient|efficiently|responsive|smooth|smoothly|modern|clean|correctly|secure|scalable|performant)\b/i;
export const OBSERVABLE =
  /[`"“\u201E«']|\d|\b(show|shows|shown|display|displays|displayed|return|returns|returned|respond|responds|response|status|redirect|redirects|redirected|list|lists|listed|contain|contains|appear|appears|visible|hidden|disabled|enabled|send|sends|sent|save|saves|saved|store|stores|stored|persist|persists|create|creates|created|delete|deletes|deleted|remove|removes|removed|reject|rejects|rejected|refuse|refuses|error|message|print|prints|output|outputs|exit|exits|download|downloads|navigate|navigates|open|opens|close|closes|count|counts|equal|equals|becomes|changes to|receive|receives|email|then|highlight|highlights|sorted|marked|checked|unchecked|lands on|takes .* to)\b/i;

export const QUOTED = /`[^`]*`|"[^"]*"|“[^”]*”|\u201E[^“”]*[“”]|«[^»]*»/g;

export const unquoted = (line: string): string => line.replace(QUOTED, "``");

export interface SpecSection {
  readonly name: string;
  readonly lines: readonly string[];
}

export function sectionsOf(markdown: string): SpecSection[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((sec) => {
      const [name = "", ...rest] = sec.split("\n");
      return {
        name: name.trim(),
        lines: rest.map((l) => l.trimEnd()).filter((l) => l.trim()),
      };
    });
}

export const headingOf = (
  markdown: string,
): { readonly id: string; readonly title: string } | null => {
  const m = /^#\s+([A-Za-z][A-Za-z0-9]*-\d+):\s*(.+?)\s*$/m.exec(markdown);
  return m?.[1] && m[2] ? { id: m[1], title: m[2] } : null;
};

export function precheckSpec(markdown: string, id?: string): string[] {
  const problems: string[] = [];
  const heading = headingOf(markdown);
  if (!heading)
    problems.push(
      "The first heading must read `# <ID>: <feature name>`, for example `# PROJ-3: Export as CSV`.",
    );
  else if (id && heading.id !== id)
    problems.push(`The heading names ${heading.id}, but the spec is saved as ${id}.`);
  const sections = sectionsOf(markdown);
  const section = (name: string) =>
    sections.find((s) => s.name.toLowerCase() === name.toLowerCase());
  for (const name of REQUIRED_SECTIONS) {
    const s = section(name);
    if (!s) problems.push(`Section "${name}" is missing.`);
    else if (!s.lines.some((l) => l.trim().startsWith("-") || l.trim().length > 3))
      problems.push(`Section "${name}" is empty.`);
  }
  for (const s of sections) {
    for (const l of s.lines)
      if (PLACEHOLDER.test(unquoted(l)) && s.name.toLowerCase() !== "open questions")
        problems.push(`Placeholder left in "${s.name}": ${l.trim().slice(0, 120)}`);
  }
  const stories = section("User stories");
  if (stories && !stories.lines.some((l) => /\bAs an?\b/i.test(l)))
    problems.push("Write each user story as `As a <role> I want <action>, so that <benefit>.`");
  const acs = section("Acceptance criteria");
  if (acs) {
    const seen = new Set<string>();
    const items = acs.lines.filter((l) => /^\s*[-*]\s+/.test(l));
    if (!items.length) problems.push("Add at least one acceptance criterion as `- AC-1: …`.");
    for (const line of items) {
      const m = /^\s*[-*]\s+(AC-\d+):\s*(.+)$/.exec(line);
      if (!m?.[1] || !m[2]) {
        problems.push(`Write each criterion as \`- AC-<n>: …\`: ${line.trim().slice(0, 120)}`);
        continue;
      }
      const ac = m[1];
      const text = m[2];
      if (seen.has(ac)) problems.push(`${ac} appears twice.`);
      seen.add(ac);
      const vague = VAGUE.exec(unquoted(text));
      if (vague && !/\d/.test(text))
        problems.push(
          `${ac} says "${vague[1]}" without a number or an observable threshold; say what exactly is measured or shown.`,
        );
      if (!OBSERVABLE.test(text) || text.replace(/[^A-Za-z]/g, "").length < 12)
        problems.push(
          `${ac} has no observable result; say what the user sees, or what the HTTP API or CLI returns.`,
        );
    }
  }
  const open = section("Open questions");
  for (const l of open?.lines ?? []) {
    const t = l.trim();
    if (/^[-*]\s+\[x\]/i.test(t) || /^[-*]?\s*(none|no open questions|n\/a)\.?$/i.test(t)) continue;
    if (/^[-*]\s+/.test(t)) {
      const q = t.replace(/^[-*]\s+(\[ \]\s*)?/, "");
      problems.push(
        q === "…" || !q
          ? "Open questions still holds the placeholder; write `- None.` or answer them."
          : `Open question: ${q.slice(0, 160)}`,
      );
    }
  }
  return problems;
}

export interface IndexRow {
  readonly id: string;
  readonly feature: string;
  readonly status: string;
  readonly folder: string;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const cleanFolder = (f: string) =>
  f
    .replace(/[`[\]()]/g, " ")
    .trim()
    .split(/\s+/)
    .find((x) => x.startsWith("features/"))
    ?.replace(/\/$/, "") ?? "";

export function indexRows(markdown: string): IndexRow[] {
  const rows: IndexRow[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const c = cells(line);
    if (!c[0] || !FEATURE_ID.test(c[0])) continue;
    rows.push({
      id: c[0],
      feature: c[1] ?? "",
      status: c[2] ?? "",
      folder: cleanFolder(c[3] ?? ""),
    });
  }
  return rows;
}

export const NEXT_FREE_ID = /Next free ID:\s*`?([A-Z][A-Z0-9]*-\d+)`?/;
