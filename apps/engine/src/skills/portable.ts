import { z } from "@hono/zod-openapi";
import { dump, JSON_SCHEMA, load } from "js-yaml";

export const resourcePath = z
  .string()
  .max(256)
  .regex(/^(references|assets)\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/);
export const ResourceFile = z
  .object({
    path: resourcePath,
    media_type: z.string().regex(/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/),
    content_base64: z
      .string()
      .max(2_800_000)
      .refine((v) => Buffer.from(v, "base64").toString("base64") === v, "Invalid base64"),
  })
  .openapi("SkillResourceFile");
export const PortableSkill = z
  .object({
    skill_md: z.string().max(150_000),
    resources: z.array(ResourceFile).max(64),
  })
  .refine(
    (p) => new Set(p.resources.map((r) => r.path)).size === p.resources.length,
    "Duplicate resource path",
  )
  .refine(
    (p) => p.resources.reduce((n, f) => n + f.content_base64.length, 0) <= 5_600_000,
    "Package exceeds size limit",
  )
  .openapi("PortableSkillPackage");

const Frontmatter = z.object({
  name: z
    .string()
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(1).max(1024),
});
export function parseSkillDocument(markdown: string) {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(markdown.replace(/\r\n/g, "\n"));
  if (!match?.[2]?.trim()) throw new Error("SKILL.md needs frontmatter and instructions");
  return { ...Frontmatter.parse(load(match[1]!, { schema: JSON_SCHEMA })), body: match[2].trim() };
}

export function renderSkillDocument(name: string, description: string, body: string) {
  return `---\n${dump(Frontmatter.parse({ name, description }), { lineWidth: -1 })}---\n\n${body.trim()}\n`;
}
