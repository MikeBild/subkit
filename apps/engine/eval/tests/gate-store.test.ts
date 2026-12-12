import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gateBlocks, gateStatus, recordProofs } from "../gate.ts";

const repo = join(import.meta.dir, "../../../..");
const skillDirs = [
  "apps/engine/src/conversations/agent/skills/content",
  "apps/engine/src/skills/seeds",
];
const baseSources = [
  "apps/engine/src/conversations/agent/prompts.ts",
  "apps/engine/src/conversations/generated-workflow-schema.ts",
  "apps/engine/src/llm/runtime/context-assembler/base-prompts.ts",
];
let root: string;
let store: typeof import("../gate-store.ts");

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "gate-store-"));
  for (const path of baseSources) write(path, "original prompt");
  for (const dir of skillDirs) write(`${dir}/skill.md`, "Original skill instruction.");
  const evalDir = join(root, "apps/engine/eval");
  mkdirSync(evalDir, { recursive: true });
  for (const file of ["gate.ts", "gate-store.ts"]) {
    copyFileSync(join(import.meta.dir, "..", file), join(evalDir, file));
  }
  symlinkSync(join(repo, "node_modules"), join(root, "node_modules"), "dir");
  store = await import(join(evalDir, "gate-store.ts"));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("bug #1081: prompt skill changes invalidate live proofs", () => {
  for (const dir of skillDirs) {
    test(`editing a skill in ${dir} makes proven live cases stale`, () => {
      const specs = [{ slug: "first" }, { slug: "second" }];
      const before = store.liveFingerprints(specs);
      const gate = recordProofs(
        { offline: {}, live: {} },
        "live",
        before,
        new Set(["first", "second"]),
        "2026-12-06",
      );
      expect(gateBlocks(gateStatus(gate.live, store.liveFingerprints(specs)))).toBe(false);
      write(`${dir}/skill.md`, "Changed skill instruction.");
      const status = gateStatus(gate.live, store.liveFingerprints(specs));
      expect(status.changed).toEqual(["first", "second"]);
      expect(gateBlocks(status)).toBe(true);
    });

    test(`adding and removing markdown in ${dir} changes the fingerprint`, () => {
      const before = store.currentPromptFingerprint();
      write(`${dir}/new-skill.md`, "New instruction.");
      expect(store.currentPromptFingerprint()).not.toBe(before);
      rmSync(join(root, dir, "new-skill.md"));
      expect(store.currentPromptFingerprint()).toBe(before);
      rmSync(join(root, dir, "skill.md"));
      expect(store.currentPromptFingerprint()).not.toBe(before);
    });
  }

  test("unchanged inputs are stable and non-markdown files are ignored", () => {
    const before = store.currentPromptFingerprint();
    for (const dir of skillDirs) write(`${dir}/notes.ts`, "Not prompt content");
    expect(store.currentPromptFingerprint()).toBe(before);
  });

  for (const path of baseSources) {
    test(`edits to ${path} still invalidate the fingerprint`, () => {
      const before = store.currentPromptFingerprint();
      write(path, "changed prompt");
      expect(store.currentPromptFingerprint()).not.toBe(before);
    });
  }
});
