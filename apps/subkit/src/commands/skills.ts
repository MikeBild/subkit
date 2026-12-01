import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import * as prompts from "@clack/prompts";
import type { components } from "@cli-core/engine-api/openapi.d.ts";
import { emitList, printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import pc from "picocolors";
import { resolveProfile } from "../config.ts";
import { EngineClient } from "../engine-client.ts";
import {
  catalogMetadataArgs,
  catalogMetadataBody,
  shortDescription,
} from "../lib/catalog-metadata.ts";
import { readRegularFile } from "../lib/path-input.ts";
import { planSync, SKILL_TARGET_DIRS, type SyncSkill } from "../lib/skill-sync.ts";
import { AGENT_FILE_RELPATH, findAgentFile } from "./agent.ts";
import { withCommandErrors } from "./command-runtime.ts";
import { exportCommand, importCommand } from "./skill-package.ts";

type Schemas = components["schemas"];

const syncCommand = defineCommand({
  meta: {
    name: "sync",
    description: "Materialize domain skills as SKILL.md for Claude Code and Codex",
  },
  args: {
    domains: {
      type: "string",
      description: "Comma-separated domain slugs (default: .subkit/agent.json of the repo)",
    },
    json: { type: "boolean", description: "JSON output", default: false },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const fromFile = args.domains ? null : findAgentFile(process.cwd());
        const domains = args.domains
          ? args.domains
              .split(",")
              .map((d) => d.trim())
              .filter(Boolean)
          : (fromFile?.config.domains ?? []);
        if (domains.length === 0) {
          process.stdout.write(
            `subkit skills sync: no domains — pass --domains or declare ${AGENT_FILE_RELPATH} (subkit agent init)\n`,
          );
          process.exitCode = 2;
          return;
        }
        const root = fromFile ? dirname(dirname(fromFile.path)) : process.cwd();
        const wantedTags = new Set(domains.map((d) => `domain:${d}`));

        const { engine_url, api_key, active_tenant_id } = resolveProfile();
        const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
        const skills: SyncSkill[] = [];
        const seen = new Set<string>();
        let expectedTotal: number | undefined;
        for (let offset = 0; ; ) {
          const { items, total } = await client.listSkills({
            status: "active",
            sort: "title",
            order: "asc",
            limit: 500,
            offset,
          });
          expectedTotal ??= total;
          if (total !== expectedTotal || (items.length === 0 && offset < total)) {
            throw new Error("The skill catalog changed during sync. Retry.");
          }
          for (const skill of items) {
            if (seen.has(skill.id))
              throw new Error("The skill catalog changed during sync. Retry.");
            seen.add(skill.id);
            if (skill.tags.some((tag) => wantedTags.has(tag))) skills.push(skill);
          }
          offset += items.length;
          if (offset >= total) break;
        }

        const summary: Record<string, { written: string[]; pruned: string[]; unchanged: number }> =
          {};
        const plans = SKILL_TARGET_DIRS.map((target) => {
          const base = join(root, target);
          const existing = new Map<string, string>();
          for (const folder of [dirname(base), base]) {
            if (lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink())
              throw new Error(`Preserving symbolic link: ${folder}`);
          }
          if (existsSync(base)) {
            for (const entry of readdirSync(base, { withFileTypes: true })) {
              if (!entry.isDirectory()) {
                existing.set(entry.name, "");
                continue;
              }
              const mdPath = join(base, entry.name, "SKILL.md");
              const file = readRegularFile(mdPath, { followSymlinks: false });
              if (file.kind !== "missing")
                existing.set(entry.name, file.kind === "file" ? file.bytes.toString("utf8") : "");
            }
          }
          return { target, base, plan: planSync(skills, existing) };
        });
        for (const { target, base, plan } of plans) {
          for (const [dir, content] of plan.writes) {
            mkdirSync(join(base, dir), { recursive: true });
            writeFileSync(join(base, dir, "SKILL.md"), content);
          }
          for (const dir of plan.prunes) {
            rmSync(join(base, dir, "SKILL.md"));
          }
          summary[target] = {
            written: [...plan.writes.keys()].sort(),
            pruned: plan.prunes,
            unchanged: plan.unchanged.length,
          };
        }

        if (args.json) {
          printJson({ root, domains, skills: skills.length, targets: summary });
          return;
        }
        process.stdout.write(
          `${pc.green("✓")} ${skills.length} skill(s) for ${domains.join(", ")} → ${root}\n`,
        );
        for (const [target, s] of Object.entries(summary)) {
          process.stdout.write(
            `  ${target}: ${s.written.length} written, ${s.unchanged} unchanged, ${s.pruned.length} pruned` +
              `${s.written.length > 0 ? ` (${s.written.join(", ")})` : ""}\n`,
          );
        }
      },
      { json: Boolean(args.json) },
    );
  },
});

const discoverMcpCommand = defineCommand({
  meta: {
    name: "discover-mcp",
    description: "Import verified static MCP Skills from one connector as reviewable drafts",
  },
  args: {
    connector: { type: "positional", required: true, description: "MCP connector id" },
    json: { type: "boolean", description: "JSON output", default: false },
  },
  async run({ args }) {
    return withCommandErrors(async () => {
      const { engine_url, api_key, active_tenant_id } = resolveProfile();
      const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
      const result = await client.discoverMcpSkills({ connector_id: args.connector });
      if (args.json) return printJson(result);
      process.stdout.write(
        `${pc.green("discovered")} ${result.imported} draft(s), ${result.updated} updated, ${result.unchanged} unchanged\n`,
      );
      for (const id of result.draft_ids) process.stdout.write(`${id}\n`);
    });
  },
});

const authorCommand = defineCommand({
  meta: { name: "author", description: "Create a reviewable skill draft from a working practice" },
  args: {
    from: { type: "string", description: "Text file with the working instructions" },
    title: { type: "string", description: "Name of the practice" },
    description: { type: "string", description: "When the team should use it" },
    connector: { type: "string", description: "Bind to this connector id" },
    workflow: { type: "string", description: "Bind to this workflow id" },
    json: { type: "boolean", default: false },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        if (args.connector && args.workflow) throw new Error("Choose one connector or workflow.");
        const ask = async (value: string | undefined, message: string) => {
          if (value?.trim()) return value.trim();
          if (!process.stdin.isTTY) throw new Error(message);
          const answer = await prompts.text({
            message,
            validate: (text) => (text?.trim() ? undefined : "Enter a value"),
          });
          if (prompts.isCancel(answer)) return null;
          return answer.trim();
        };
        const title = await ask(args.title, "What is the practice called?");
        if (!title) return;
        const description = await ask(args.description, "When should SubKit use it?");
        if (!description) return;
        const body = await ask(
          args.from ? readFileSync(args.from, "utf8") : undefined,
          "How does your team do this work?",
        );
        if (!body) return;
        const profile = resolveProfile();
        const client = new EngineClient({
          engine_url: profile.engine_url,
          api_key: profile.api_key,
          tenant: profile.active_tenant_id,
        });
        const skill = await client.createSkill({
          title,
          description,
          body,
          status: "draft",
          scope: args.connector ? "connector" : args.workflow ? "workflow" : "global",
          ...(args.connector ? { connector_id: args.connector } : {}),
          ...(args.workflow ? { workflow_id: args.workflow } : {}),
        });
        if (args.json) printJson(skill);
        else process.stdout.write(`Draft saved: ${skill.title} (${skill.id})\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const previewCommand = defineCommand({
  meta: { name: "preview", description: "Try a skill on sample data" },
  args: {
    id: { type: "positional", required: true },
    compare: { type: "boolean", description: "Also generate the same example without the skill" },
    example: { type: "string", required: true, description: "Sample task and data in a text file" },
    json: { type: "boolean", default: false },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const profile = resolveProfile();
        const client = new EngineClient({
          engine_url: profile.engine_url,
          api_key: profile.api_key,
          tenant: profile.active_tenant_id,
        });
        const preview = await client.previewSkill({
          id: args.id,
          example: readFileSync(args.example, "utf8"),
          compare_without_skill: Boolean(args.compare),
        });
        if (args.json) printJson(preview);
        else
          process.stdout.write(
            preview.baseline
              ? `With skill:\n${preview.result}\nWithout skill:\n${preview.baseline.result}\n`
              : `${preview.result}\n`,
          );
      },
      { json: Boolean(args.json) },
    );
  },
});

const listCommand = defineCommand({
  meta: { name: "list", description: "List skills" },
  args: {
    limit: { type: "string", description: "Max rows", default: "20" },
    json: { type: "boolean", description: "JSON output", default: false },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(
      async () => {
        const { items } = await client.listSkills({ limit: Number(args.limit) });
        const rows = items.map((r) =>
          args.json ? r : { ...r, description: shortDescription(r.description) },
        );
        emitList(!!args.json, ["id", "title", "category", "description", "status"], rows);
      },
      { json: Boolean(args.json) },
    );
  },
});

const getCommand = defineCommand({
  meta: { name: "get", description: "Get a skill by id" },
  args: {
    review: { type: "boolean", description: "Compare this draft with its original version" },
    id: { type: "positional", required: true, description: "Skill id" },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      const skill = args.review
        ? await client.reviewSkill(args.id)
        : await client.getSkill(args.id);
      printJson(skill);
    });
  },
});

const createCommand = defineCommand({
  meta: { name: "create", description: "Create a skill from a JSON file" },
  args: {
    file: { type: "string", required: true, description: "Path to SkillDef JSON" },
  },
  async run({ args }) {
    const { readFileSync } = await import("node:fs");
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      const body = JSON.parse(
        readFileSync(String(args.file), "utf8"),
      ) as Schemas["CreateSkillBody"];
      const skill = await client.createSkill(body);
      printJson(skill);
    });
  },
});

const patchCommand = defineCommand({
  meta: { name: "patch", description: "Update a skill" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
    file: { type: "string", description: "Path to JSON patch file" },
    title: { type: "string", description: "New title" },
    ...catalogMetadataArgs,
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      let body: Schemas["UpdateSkillBody"] = {};
      if (args.file) {
        const { readFileSync } = await import("node:fs");
        body = JSON.parse(readFileSync(String(args.file), "utf8")) as Schemas["UpdateSkillBody"];
      }
      if (args.title) body.title = args.title;
      Object.assign(body, catalogMetadataBody(args));
      const skill = await client.patchSkill(args.id, body);
      printJson(skill);
    });
  },
});

function reviewedSkillCommand(action: "publish" | "revise") {
  return defineCommand({
    meta: {
      name: action,
      description:
        action === "publish"
          ? "Publish the reviewed draft version"
          : "Start a revision of the reviewed skill version",
    },
    args: {
      id: { type: "positional", required: true },
      version: { type: "string", required: true, description: "Reviewed version number" },
    },
    async run({ args }) {
      return withCommandErrors(async () => {
        const version = Number(args.version);
        if (!Number.isSafeInteger(version) || version < 1)
          throw new Error("Provide the reviewed version number.");
        const { engine_url, api_key, active_tenant_id } = resolveProfile();
        const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
        printJson(
          action === "publish"
            ? await client.publishSkill(args.id, version)
            : await client.reviseSkill(args.id, version),
        );
      });
    },
  });
}

function mcpPublicationCommand(published: boolean) {
  return defineCommand({
    meta: {
      name: published ? "publish-mcp" : "unpublish-mcp",
      description: published
        ? "Expose an active skill through MCP Skills"
        : "Stop exposing a skill through MCP Skills",
    },
    args: { id: { type: "positional", required: true, description: "Skill id" } },
    async run({ args }) {
      return withCommandErrors(async () => {
        const { engine_url, api_key, active_tenant_id } = resolveProfile();
        const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
        const current = await client.getSkill(args.id);
        if (current.status !== "active")
          throw new Error("Only active skills can be published through MCP.");
        const skill = await client.patchSkill(args.id, {
          mcp_published: published,
          expected_version: current.version,
        });
        process.stdout.write(`${published ? "MCP published" : "MCP unpublished"}: ${skill.id}\n`);
      });
    },
  });
}

const activateCommand = defineCommand({
  meta: { name: "activate", description: "Activate a skill" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      await client.activateSkill(args.id);
      process.stdout.write(`${pc.green("activated")}\n`);
    });
  },
});

const archiveCommand = defineCommand({
  meta: { name: "archive", description: "Archive a skill" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      await client.archiveSkill(args.id);
      process.stdout.write(`${pc.green("archived")}\n`);
    });
  },
});

const historyCommand = defineCommand({
  meta: { name: "history", description: "Show a skill's version history (newest first)" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
    json: { type: "boolean", description: "JSON output", default: false },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(
      async () => {
        const { items } = await client.skillHistory(args.id);
        emitList(
          !!args.json,
          ["audit_entry_id", "version", "title", "lifecycle", "updated_at", "has_snapshot"],
          items,
        );
      },
      { json: Boolean(args.json) },
    );
  },
});

const restoreCommand = defineCommand({
  meta: { name: "restore", description: "Restore a skill to a prior audited snapshot" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
    to: {
      type: "string",
      required: true,
      description: "audit_entry_id from `subkit skills history`",
    },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      const skill = await client.restoreSkill(args.id, String(args.to));
      printJson(skill);
    });
  },
});

const deleteCommand = defineCommand({
  meta: { name: "delete", description: "Delete a skill" },
  args: {
    id: { type: "positional", required: true, description: "Skill id" },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    return withCommandErrors(async () => {
      if (process.stdin.isTTY) {
        const confirmed = await prompts.confirm({ message: `Delete skill "${args.id}"?` });
        if (!confirmed || prompts.isCancel(confirmed)) return;
      }
      await client.deleteSkill(args.id);
      process.stdout.write(`${pc.green("deleted")}\n`);
    });
  },
});

export const skillsCommand = defineCommand({
  meta: { name: "skills", description: "Manage skills" },
  subCommands: {
    list: listCommand,
    get: getCommand,
    create: createCommand,
    import: importCommand,
    export: exportCommand,
    author: authorCommand,
    preview: previewCommand,
    patch: patchCommand,
    edit: patchCommand,
    publish: reviewedSkillCommand("publish"),
    "publish-mcp": mcpPublicationCommand(true),
    "unpublish-mcp": mcpPublicationCommand(false),
    revise: reviewedSkillCommand("revise"),
    activate: activateCommand,
    archive: archiveCommand,
    history: historyCommand,
    restore: restoreCommand,
    delete: deleteCommand,
    sync: syncCommand,
    "discover-mcp": discoverMcpCommand,
  },
});
