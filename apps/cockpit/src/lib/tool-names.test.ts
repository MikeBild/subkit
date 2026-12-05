import { expect, test } from "bun:test";
import { CATALOGS, type TranslationKey } from "@/lib/i18n";
import { toolLabel } from "./tool-presentation";

const ENGINE_TOOLS_OUTSIDE_COCKPIT_TYPECHECK = "../../../engine/src/conversations/tools/index.ts";

async function chatToolNames(): Promise<string[]> {
  const { listTools } = (await import(ENGINE_TOOLS_OUTSIDE_COCKPIT_TYPECHECK)) as {
    listTools: () => { name: string }[];
  };
  return listTools()
    .map((tool) => tool.name)
    .sort();
}

function keysOf(name: string): TranslationKey[] {
  const label = toolLabel(name);
  if (label.kind === "key") return [label.key];
  if (label.kind === "background") return [label.words.active, label.words.past];
  return [];
}

test("every tool the chat can call has its own German and English label", async () => {
  const names = await chatToolNames();
  expect(names.length).toBeGreaterThan(100);
  const unnamed = names.filter((name) => toolLabel(name).kind === "literal");
  expect(unnamed).toEqual([]);
  const missing = names.flatMap((name) =>
    keysOf(name).filter((key) => !CATALOGS.de[key]?.trim() || !CATALOGS.en[key]?.trim()),
  );
  expect(missing).toEqual([]);
});
