import assert from 'node:assert/strict';

const SEARCH = ['q', 'query', 'search'];

// One answered request of the source list, for the evidence of knowledge-pagination.mjs.
export function sourceRequest({url, status, data}, count) {
  assert.equal(status, 200);
  const q = new URL(url).searchParams;
  const search_terms = SEARCH.filter(name => q.has(name));
  // A search counts its matches; every other page counts all sources.
  if (search_terms.length) assert.ok(data.total <= count);
  else assert.equal(data.total, count);
  return {offset:Number(q.get('offset')), limit:Number(q.get('limit')), total:data.total,
    items:data.items.length, status, search_terms};
}
