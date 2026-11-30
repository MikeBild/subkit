import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import { resolveProfile } from "../config.ts";
import { EngineClient } from "../engine-client.ts";
import { readRegularFile } from "../lib/path-input.ts";
import { withCommandErrors } from "./command-runtime.ts";

function client() {
  const profile = resolveProfile();
  return new EngineClient({
    engine_url: profile.engine_url,
    tenant: profile.active_tenant_id,
    api_key: profile.api_key,
  });
}
const VALID_PATH =
  /^(references|assets)\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
function readPackageFile(path: string, maxBytes: number) {
  const file = readRegularFile(path, { followSymlinks: false, maxBytes });
  if (file.kind !== "file") throw new Error(`Expected a regular package file: ${path}`);
  return file.bytes;
}
function readPackage(root: string) {
  const resources: { path: string; media_type: string; content_base64: string }[] = [];
  let bytes = 0;
  function collect(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (!VALID_PATH.test(path) || path.length > 256)
        throw new Error(`Invalid resource path: ${path}`);
      if (entry.isDirectory()) {
        collect(path);
        continue;
      }
      if (!entry.isFile()) throw new Error(`Unsupported resource: ${path}`);
      const file = join(root, path);
      if (resources.length >= 64) throw new Error("Skill package exceeds resource limits.");
      const content = readPackageFile(file, Math.min(2_000_000, 4_000_000 - bytes));
      bytes += content.length;
      resources.push({
        path,
        media_type: Bun.file(file).type.split(";")[0] || "application/octet-stream",
        content_base64: content.toString("base64"),
      });
    }
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === "SKILL.md" && entry.isFile()) continue;
    if ((entry.name === "assets" || entry.name === "references") && entry.isDirectory())
      collect(entry.name);
    else throw new Error(`Unsupported package entry: ${entry.name}`);
  }
  const doc = join(root, "SKILL.md");
  return { skill_md: readPackageFile(doc, 150_000).toString("utf8"), resources };
}
export const importCommand = defineCommand({
  meta: {
    name: "import",
    description: "Inspect a portable skill directory and optionally save a draft",
  },
  args: {
    directory: { type: "positional", required: true },
    save: { type: "boolean", default: false, description: "Save the inspected package as a draft" },
  },
  async run({ args }) {
    await withCommandErrors(async () => {
      const pkg = readPackage(resolve(args.directory));
      const result = await client().importSkillPackage({ ...pkg, preview: !args.save });
      printJson(result);
    });
  },
});
export const exportCommand = defineCommand({
  meta: {
    name: "export",
    description: "Export SKILL.md, references and assets into a new directory",
  },
  args: { id: { type: "positional", required: true }, to: { type: "string", required: true } },
  async run({ args }) {
    await withCommandErrors(async () => {
      const pkg = await client().exportSkillPackage(args.id);
      const target = resolve(args.to);
      if (lstatSync(target, { throwIfNoEntry: false }))
        throw new Error("Choose a new directory to export the skill.");
      const stage = mkdtempSync(join(dirname(target), `.${basename(target)}-`));
      try {
        writeFileSync(join(stage, "SKILL.md"), pkg.skill_md);
        for (const file of pkg.resources) {
          if (!VALID_PATH.test(file.path)) throw new Error("Invalid exported resource path.");
          const location = join(stage, file.path);
          mkdirSync(dirname(location), { recursive: true });
          writeFileSync(location, Buffer.from(file.content_base64, "base64"), { flag: "wx" });
        }
        renameSync(stage, target);
        process.stdout.write(`${target}\n`);
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    });
  },
});
