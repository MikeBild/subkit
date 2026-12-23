import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { domainsOfItem } from "../agent/index.ts";
import { connectorDocumentChunks, connectors as connectorsTable } from "../db/schema/index.ts";
import { loadChunks } from "../llm/runtime/context-assembler/loaders.ts";
import type { ToolContext } from "./tools/index.ts";

const DOCS_EXCERPT_CAP_CHARS = 1_500;
const DOCS_SNIPPETS_PER_CONNECTOR = 4;

export interface GroundedConnector {
  id: string;
  slug: string;
  display_name: string;
  driver: string;
  base_url: string | null;
  auth_type: string;
  description: string | null;
  self_description: { links?: { url?: string }[] } | null;
  environment?: "dev" | "prod";
  category?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveConnectors(
  ctx: Pick<ToolContext, "db" | "tenant_id">,
  refs: string[],
  environment?: "dev" | "prod",
): Promise<{ resolved: GroundedConnector[]; unresolved: string[]; selection_notes: string[] }> {
  const ids = [...new Set(refs.filter((r) => UUID_RE.test(r)))];
  const slugs = [...new Set(refs.filter((r) => !UUID_RE.test(r)))];
  if (ids.length === 0 && slugs.length === 0)
    return { resolved: [], unresolved: [], selection_notes: [] };
  const idFilter = ids.length > 0 ? inArray(connectorsTable.id, ids) : null;
  const slugFilter = slugs.length > 0 ? inArray(connectorsTable.slug, slugs) : null;
  const refFilter =
    idFilter && slugFilter ? or(idFilter, slugFilter) : (idFilter ?? slugFilter ?? undefined);
  const rows = await ctx.db
    .select({
      id: connectorsTable.id,
      slug: connectorsTable.slug,
      display_name: connectorsTable.display_name,
      driver: connectorsTable.driver,
      base_url: connectorsTable.base_url,
      auth_type: connectorsTable.auth_type,
      config: connectorsTable.config,
      self_description: connectorsTable.self_description,
      environment: connectorsTable.environment,
      category: connectorsTable.category,
    })
    .from(connectorsTable)
    .where(
      and(
        eq(connectorsTable.tenant_id, ctx.tenant_id),
        isNull(connectorsTable.deleted_at),
        refFilter,
      ),
    );
  const selection_notes: string[] = [];
  const selectedIds = new Set(ids);
  for (const slug of slugs) {
    const candidates = rows.filter((row) => row.slug === slug);
    const prod = candidates.filter((row) => row.environment === "prod");
    if (environment === "prod" && candidates.length > 1 && prod.length === 1) {
      selectedIds.add(prod[0]!.id);
      selection_notes.push(
        `Selected prod connector ${slug} (${prod[0]!.id}) because it is the only production connector with this slug.`,
      );
    } else {
      for (const candidate of candidates) selectedIds.add(candidate.id);
    }
  }
  const resolved: GroundedConnector[] = rows
    .filter((row) => selectedIds.has(row.id))
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      display_name: row.display_name,
      driver: row.driver,
      base_url: row.base_url,
      auth_type: row.auth_type,
      description:
        typeof (row.config as Record<string, unknown> | null)?.description === "string"
          ? ((row.config as Record<string, unknown>).description as string)
          : null,
      self_description: (row.self_description as { links?: { url?: string }[] } | null) ?? null,
      environment: row.environment,
      category: row.category,
    }));
  const seen = new Set<string>();
  for (const r of resolved) {
    seen.add(r.id);
    seen.add(r.slug);
  }
  const unresolved = refs.filter((r) => !seen.has(r));
  return { resolved, unresolved, selection_notes };
}

function docsExcerptQueries(
  goal: string,
  c: Pick<GroundedConnector, "display_name" | "slug">,
): string[] {
  return [
    ...new Set(
      [
        goal,
        c.display_name,
        c.slug.replaceAll("-", " "),
        "endpoint",
        "request",
        "recipient",
      ].filter(Boolean),
    ),
  ];
}

export async function loadDocsExcerpt(ctx: ToolContext, goal: string, c: GroundedConnector) {
  const chunks: Awaited<ReturnType<typeof loadChunks>> = [];
  const seen = new Set<string>();
  for (const query of docsExcerptQueries(goal, c)) {
    for (const chunk of await loadChunks(ctx.tenant_id, c.id, query, ctx.db)) {
      if (seen.has(chunk.id)) continue;
      seen.add(chunk.id);
      chunks.push(chunk);
      if (chunks.length >= DOCS_SNIPPETS_PER_CONNECTOR) break;
    }
    if (chunks.length >= DOCS_SNIPPETS_PER_CONNECTOR) break;
  }
  if (chunks.length === 0) return [];
  const rows = await ctx.db
    .select({ id: connectorDocumentChunks.id, content: connectorDocumentChunks.content })
    .from(connectorDocumentChunks)
    .where(
      and(
        eq(connectorDocumentChunks.tenant_id, ctx.tenant_id),
        eq(connectorDocumentChunks.connector_id, c.id),
        inArray(
          connectorDocumentChunks.id,
          chunks.map((chunk) => chunk.id),
        ),
      ),
    );
  const content = new Map(rows.map((row) => [row.id, row.content]));
  const lines: string[] = [];
  let budget = DOCS_EXCERPT_CAP_CHARS;
  for (const chunk of chunks.slice(0, DOCS_SNIPPETS_PER_CONNECTOR)) {
    const head = chunk.title ?? chunk.path ?? "(doc)";
    const snippet = (content.get(chunk.id) ?? chunk.snippet).slice(0, budget);
    lines.push(`- ${head}: ${snippet.replace(/\s+/g, " ").trim()}`);
    budget -= snippet.length;
    if (budget <= 0) break;
  }
  return lines;
}

export function connectorDomains(
  connectors: readonly GroundedConnector[],
  explicit: readonly string[] | undefined,
): string[] {
  return [
    ...new Set([
      ...(explicit ?? []),
      ...connectors.flatMap((c) => domainsOfItem({ tags: [], category: c.category ?? null })),
    ]),
  ];
}
