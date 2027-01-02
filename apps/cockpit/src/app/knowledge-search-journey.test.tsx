import { expect } from "bun:test";
import { CATALOGS } from "@/lib/i18n";
import { journeys, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

type Journey = Awaited<ReturnType<typeof mount>>;
const text = (app: Journey) => app.dom.window.document.body.textContent ?? "";
async function shows(app: Journey, words: string) {
  for (let round = 0; round < 100 && !text(app).includes(words); round++) await app.settle(1);
  expect(text(app)).toContain(words);
}

const source = (index: number, name = `Source ${index}`) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  tenant_id: "00000000-0000-4000-8000-999999999999",
  name,
  slug: `source-${index}`,
  description: null,
  category: "operations",
  tags: [],
  scope: "global",
  status: "active",
  source_type: "inline",
  source_uri: null,
  version: 1,
  chunk_count: 1,
  bytes_total: 10,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
});

const library = (size: number) => {
  const all = Array.from({ length: size }, (_, index) => source(index));
  all.push(source(size, "Needle handbook"));
  const searches: string[] = [];
  const route = (url: URL) => {
    const q = url.searchParams.get("q");
    if (q) searches.push(q);
    const matching = q
      ? all.filter((item) => item.name.toLowerCase().includes(q.toLowerCase()))
      : all;
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    return {
      items: matching.slice(offset, offset + limit),
      total: matching.length,
      sections_total: matching.length,
    };
  };
  return { searches, routes: { "/v1/knowledge-sources": route } };
};

isolated("bug #1853: the Library finds a source behind the first 2,000 by its name", async () => {
  const { routes, searches } = library(2000);
  const app = await mount("/knowledge?q=needle", { permissions: ALL_PERMISSIONS, routes });
  await shows(app, "Needle handbook");
  expect(text(app)).toContain(
    CATALOGS.de["kn.partial.searchAll"].replace("{n}", "2.000").replace("{total}", "2.001"),
  );
  expect(searches).toContain("needle");
});

isolated("a small Library searches what it has loaded", async () => {
  const { routes, searches } = library(3);
  const app = await mount("/knowledge?q=needle", { permissions: ALL_PERMISSIONS, routes });
  await shows(app, "Needle handbook");
  expect(searches).toEqual([]);
});
