import type { ToolListFilter } from "../tools/index.ts";

const ALL_SURFACES: readonly ToolListFilter[] = [
  { surface: "chat" },
  { surface: "mcp", mcpMode: "product" },
  { surface: "mcp", mcpMode: "authoring" },
  { surface: "mcp", mcpMode: "admin" },
];

const TOOL_ALIASES: Readonly<Record<string, string>> = {
  save_my_note: "remember_for_me",
  save_my_notes: "remember_for_me",
  save_note: "remember_for_me",
  save_notes: "remember_for_me",
  add_note: "remember_for_me",
  add_my_note: "remember_for_me",
  create_note: "remember_for_me",
  create_my_note: "remember_for_me",
  store_note: "remember_for_me",
  store_my_note: "remember_for_me",
  take_note: "remember_for_me",
  write_note: "remember_for_me",
  remember: "remember_for_me",
  remember_note: "remember_for_me",
  remember_this: "remember_for_me",
  personal_note: "remember_for_me",
  personal_notes: "remember_for_me",
  search_my_notes: "find_my_notes",
  search_notes: "find_my_notes",
  list_my_notes: "find_my_notes",
  list_notes: "find_my_notes",
  find_notes: "find_my_notes",
  get_my_note: "read_my_note",
  get_note: "read_my_note",
  open_my_note: "read_my_note",
  read_note: "read_my_note",
};

const NON_TOOL_PREFIX = /^(connector|vendor_recipe|manifest|surface|recipe|template|skill)\./;

function toolNameOf(missingCapability: string): string | null {
  const slug = missingCapability.trim().toLowerCase();
  if (slug.length === 0 || NON_TOOL_PREFIX.test(slug)) return null;
  const bare = slug.startsWith("tool.") ? slug.slice("tool.".length) : slug;
  const name = bare.replace(/[\s-]+/g, "_");
  return /^[a-z][a-z0-9_]*$/.test(name) ? name : null;
}

let cachedToolNames: ReadonlySet<string> | null = null;

export async function registeredToolNames(): Promise<ReadonlySet<string>> {
  if (!cachedToolNames) {
    const { getUnifiedRegistry } = await import("../tools/index.ts");
    const registry = getUnifiedRegistry();
    const names = new Set<string>();
    for (const filter of ALL_SURFACES) for (const d of registry.list(filter)) names.add(d.name);
    cachedToolNames = names;
  }
  return cachedToolNames;
}

export function registeredToolForGap(
  missingCapability: string | null | undefined,
  known: ReadonlySet<string>,
): string | null {
  if (!missingCapability) return null;
  const name = toolNameOf(missingCapability);
  if (!name) return null;
  if (known.has(name)) return name;
  const alias = TOOL_ALIASES[name];
  return alias && known.has(alias) ? alias : null;
}
