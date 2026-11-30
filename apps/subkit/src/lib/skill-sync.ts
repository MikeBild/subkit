import { createHash } from "node:crypto";
import { dump } from "js-yaml";

export const SKILL_TARGET_DIRS = [".claude/skills", ".agents/skills"] as const;
export const MANAGED_MARKER = "<!-- managed-by: subkit — do not edit; run `subkit skills sync` -->";

export interface SyncSkill {
  id: string;
  slug: string | null;
  title: string;
  description?: string | null;
  body: string;
  tags: string[];
  version: number;
  pitfalls?: string[];
  best_practices?: string[];
}

export function skillDirName(skill: Pick<SyncSkill, "slug" | "title">): string {
  if (skill.slug) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.slug) || skill.slug.length > 64) {
      throw new Error(`Invalid skill directory name: ${skill.slug}`);
    }
    return skill.slug;
  }
  const kebab = skill.title
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  return kebab || "skill";
}

function renderDocument(skill: SyncSkill, legacy: boolean): string {
  const domains = skill.tags.filter((t) => t.startsWith("domain:"));
  const domainNote =
    domains.length > 0
      ? ` Applies when working in the ${domains.map((d) => d.slice("domain:".length)).join(", ")} domain(s).`
      : "";
  const description =
    (!legacy && skill.description?.trim()) ||
    `${skill.title}.${domainNote} Curated convention from the subkit engine.`;
  const lines = [
    "---",
    `name: ${skillDirName(skill)}`,
    legacy
      ? `description: ${description.replace(/\n/g, " ")}`
      : dump({ description }, { lineWidth: -1 }).trimEnd(),
    "---",
    MANAGED_MARKER,
    `<!-- subkit skill ${skill.id} v${skill.version} -->`,
    "",
    skill.body.trim(),
  ];
  if (skill.best_practices && skill.best_practices.length > 0) {
    lines.push("", "## Best practices", ...skill.best_practices.map((b) => `- ${b}`));
  }
  if (skill.pitfalls && skill.pitfalls.length > 0) {
    lines.push("", "## Pitfalls", ...skill.pitfalls.map((p) => `- ${p}`));
  }
  const content = `${lines.join("\n")}\n`;
  if (legacy) return content;
  return content.replace(MANAGED_MARKER, `${MANAGED_MARKER}\n<!-- sha256: ${digest(content)} -->`);
}

export function renderSkillMd(skill: SyncSkill) {
  return renderDocument(skill, false);
}

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function verified(content: string): boolean {
  const match = content.match(/\n<!-- sha256: ([a-f0-9]{64}) -->/);
  return (
    !!match &&
    content.includes(MANAGED_MARKER) &&
    digest(content.replace(match[0], "")) === match[1]
  );
}

interface SyncPlan {
  writes: Map<string, string>;
  unchanged: string[];
  prunes: string[];
}

export function planSync(skills: SyncSkill[], existing: Map<string, string>): SyncPlan {
  const desired = new Map<string, string>();
  const source = new Map<string, SyncSkill>();
  for (const skill of skills) {
    const dir = skillDirName(skill);
    if (desired.has(dir)) throw new Error(`Multiple skills use the directory ${dir}`);
    desired.set(dir, renderSkillMd(skill));
    source.set(dir, skill);
  }
  const writes = new Map<string, string>();
  const unchanged: string[] = [];
  for (const [dir, content] of desired) {
    if (existing.get(dir) === content) unchanged.push(dir);
    else {
      const current = existing.get(dir);
      const skill = source.get(dir)!;
      const sameSource = current?.includes(`<!-- subkit skill ${skill.id} v`);
      if (
        current !== undefined &&
        !(verified(current) && sameSource) &&
        current !== renderDocument(skill, true)
      ) {
        throw new Error(
          `Preserving unverified local SKILL.md in ${dir}. Move it aside before syncing.`,
        );
      }
      writes.set(dir, content);
    }
  }
  const prunes: string[] = [];
  for (const [dir, content] of existing) {
    if (!desired.has(dir) && verified(content)) prunes.push(dir);
  }
  return { writes, unchanged, prunes: prunes.sort() };
}
