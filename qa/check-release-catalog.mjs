import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createSpecResults } from "./spec-results.mjs";

const evidencePath = process.env.QA_RUNTIME + "/evidence/spec-results.json";
const release = (() => {
  try { return JSON.parse(process.env.QA_RELEASE ?? ""); } catch { return null; }
})();
const prior = (() => {
  try { return existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, "utf8")) : { schema_version: 1, cases: [] }; } catch { return { schema_version: 1, cases: [] }; }
})();
const results = createSpecResults({ file: evidencePath, release: process.env.QA_RELEASE_TAG ?? release?.tag ?? null });
const headers = { authorization: "Bearer " + process.env.SUBKIT_API_KEY };
const base = process.env.QA_BASE + "/v1/connector-templates";

function safeId(value) { return String(value).replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, ""); }
async function fetchJson(url, options = {}) {
  let response;
  try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(18_000) }); }
  catch (error) { return { kind: "transport", reason: error instanceof Error ? error.name : "unknown" }; }
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { return { kind: "invalid-json", httpStatus: response.status }; }
  if (!response.ok) return { kind: "http", httpStatus: response.status, json };
  return { kind: "ok", json };
}

async function main() {
  if (!release || !/^[0-9a-f]{40}$/.test(release.product_commit ?? "")) {
    await results.runCase({ id: "release-catalog-input", title: "Validate verified release metadata", steps: [{ id: "product-commit", action: "Read product commit from QA_RELEASE", expected: "40-character Git SHA" }] }, async ({ fail }) => {
      fail("product-commit", { present: Boolean(release), productCommit: release?.product_commit ?? null });
    });
    return;
  }
  const sourceUrl = "https://raw.githubusercontent.com/MikeBild/subkit/" + release.product_commit + "/apps/engine/src/connectors/templates.json";
  // curl honors the managed runner's HTTPS proxy; do not pass the engine credential upstream.
  let source;
  try {
    const manifest = execFileSync("curl", ["--fail", "--silent", "--show-error", "--max-time", "30",
      "--retry", "2", "--proto", "=https", sourceUrl], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    source = { kind: "ok", json: JSON.parse(manifest) };
  } catch (error) {
    source = { kind: error instanceof SyntaxError ? "invalid-json" : "transport", reason: error.name };
  }
  const sourceAvailable = source.kind === "ok" && Array.isArray(source.json) && source.json.length > 0;
  await results.runCase({ id: "release-recipe-source", title: "Load the template specification at the verified product commit", steps: [{ id: "load-manifest", action: "Fetch the released template manifest", expected: "nonempty JSON array" }] }, async ({ pass, block, fail }) => {
    if (!sourceAvailable) {
      const actual = { kind: source.kind, httpStatus: source.httpStatus ?? null, reason: source.reason ?? null };
      if (source.kind === "transport" || source.kind === "invalid-json" || source.kind === "http") block("load-manifest", "verified release manifest unavailable", ["release-catalog.json"]);
      else fail("load-manifest", actual, ["release-catalog.json"]);
      return;
    }
    pass("load-manifest", { templates: source.json.length }, ["release-catalog.json"]);
  });
  if (!sourceAvailable) return;
  const templates = source.json;
  await results.runCase({ id: "all-template-slugs", title: "List released built-in templates by HTTP", steps: [{ id: "compare-slugs", action: "Compare HTTP built-in template slugs to the release manifest", expected: templates.map((item) => item.slug).sort() }] }, async ({ pass, block, fail }) => {
    const observed = await fetchJson(base, { headers });
    if (observed.kind === "transport" || observed.kind === "invalid-json") return block("compare-slugs", "engine catalog unavailable: " + (observed.reason ?? observed.kind), ["release-catalog.json"]);
    const actual = observed.kind === "ok" ? (observed.json.items?.filter((item) => item.source === "builtin").map((item) => item.slug).sort() ?? null) : { httpStatus: observed.httpStatus };
    try { assert.deepEqual(actual, templates.map((item) => item.slug).sort()); pass("compare-slugs", actual, ["release-catalog.json"]); }
    catch { fail("compare-slugs", actual, ["release-catalog.json"]); }
  });
  for (const template of templates) {
    const slug = String(template.slug);
    const recipes = Array.isArray(template.recipes) ? template.recipes : [];
    const listUrl = base + "/" + encodeURIComponent(slug) + "/recipes";
    await results.runCase({ id: "recipes-" + safeId(slug), title: "List released recipes for " + slug, steps: [{ id: "compare-recipe-slugs", action: "Compare recipe slugs to the release manifest", expected: recipes.map((item) => item.slug).sort() }] }, async ({ pass, block, fail }) => {
      const observed = await fetchJson(listUrl, { headers });
      if (observed.kind === "transport" || observed.kind === "invalid-json") return block("compare-recipe-slugs", "engine recipe catalog unavailable: " + (observed.reason ?? observed.kind), ["release-catalog.json"]);
      const actual = observed.kind === "ok" ? (observed.json.recipes?.map((item) => item.slug).sort() ?? null) : { httpStatus: observed.httpStatus };
      try { assert.deepEqual(actual, recipes.map((item) => item.slug).sort()); pass("compare-recipe-slugs", actual, ["release-catalog.json"]); }
      catch { fail("compare-recipe-slugs", actual, ["release-catalog.json"]); }
    });
    for (const recipe of recipes) {
      const expected = { slug: recipe.slug, title: recipe.title, steps: recipe.workflow?.steps?.map((step) => ({ id: step.id, kind: step.kind })) ?? null };
      const detailUrl = listUrl + "/" + encodeURIComponent(recipe.slug);
      await results.runCase({ id: "recipe-" + safeId(slug) + "-" + safeId(recipe.slug), title: "Open released recipe " + slug + "/" + recipe.slug, steps: [{ id: "compare-workflow-shape", action: "Compare recipe identity and workflow step shape", expected }] }, async ({ pass, block, fail }) => {
        const observed = await fetchJson(detailUrl, { headers });
        if (observed.kind === "transport" || observed.kind === "invalid-json") return block("compare-workflow-shape", "engine recipe detail unavailable: " + (observed.reason ?? observed.kind), ["release-catalog.json"]);
        const actual = observed.kind === "ok" ? { slug: observed.json.slug, title: observed.json.title, steps: observed.json.workflow?.steps?.map((step) => ({ id: step.id, kind: step.kind })) ?? null } : { httpStatus: observed.httpStatus };
        try { assert.deepEqual(actual, expected); pass("compare-workflow-shape", actual, ["release-catalog.json"]); }
        catch { fail("compare-workflow-shape", actual, ["release-catalog.json"]); }
      });
    }
  }
}

try { await main(); }
finally {
  const catalog = results.cases;
  const merged = { ...prior, schema_version: 1, release: prior.release ?? (process.env.QA_RELEASE_TAG ?? release?.tag ?? null), cases: [...(Array.isArray(prior.cases) ? prior.cases : []), ...catalog] };
  writeFileSync(evidencePath, JSON.stringify(merged, null, 2) + "\n", { mode: 0o600 });
  writeFileSync(process.env.QA_RUNTIME + "/evidence/release-catalog.json", JSON.stringify({ cases: catalog.length, statuses: catalog.reduce((all, item) => ({ ...all, [item.status]: (all[item.status] ?? 0) + 1 }), {}) }, null, 2) + "\n", { mode: 0o600 });
  console.log("Release catalog cases: " + catalog.length + ", failures: " + catalog.filter((item) => item.status === "failed").length);
}
if (results.hasFailures()) process.exitCode = 1;
