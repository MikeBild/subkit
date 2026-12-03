import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const released = JSON.parse(readFileSync(process.argv[2]));
const provenance = JSON.parse(readFileSync(process.env.QA_RUNTIME + '/release.json'));
const get = async path => {
  const response = await fetch(new URL(path, base), {
    headers: { authorization: 'Bearer ' + process.env.SUBKIT_API_KEY },
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, path);
  return response.json();
};
const { items } = await get('/v1/connector-templates');
const rows = [];
for (let start = 0; start < items.length; start += 6) {
  rows.push(...await Promise.all(items.slice(start, start + 6).map(async item => {
    const list = await get('/v1/connector-templates/' + encodeURIComponent(item.slug) + '/recipes');
    return { template: item.slug, recipes: list.recipes.map(recipe => recipe.slug).sort() };
  })));
}
const expected = new Map(released.map(item => [item.slug, (item.recipes ?? []).map(recipe => recipe.slug).sort()]));
const mismatches = rows.filter(row => JSON.stringify(row.recipes) !== JSON.stringify(expected.get(row.template)));
const recipes = rows.reduce((sum, row) => sum + row.recipes.length, 0);
const pack = await get('/v1/recipe-packs/solutions');
writeFileSync(process.argv[3], JSON.stringify({
  product_commit: provenance.product_commit, templates: items.length, recipes, mismatches, rows,
  solutions: pack.recipes.map(entry => ({
    slug: entry.recipe_slug, title: entry.title, executable: Boolean(entry.workflow?.steps?.length),
    connectors: entry.connectors.map(binding => binding.template),
  })),
}, null, 2) + '\n');
assert.equal(items.length, expected.size);
assert.deepEqual(mismatches, []);
assert.equal(recipes, 248);
