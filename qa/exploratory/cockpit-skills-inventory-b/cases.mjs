import assert from 'node:assert/strict';

const sort = 'cockpit-skills-inventory-name-sort-b';
const current = [
  'cockpit-skills-category-inventory-filter-b',
  'cockpit-skills-inventory-reopen-detail-b',
  'cockpit-skills-status-inventory-group-b',
  'cockpit-skills-unicode-inventory-search-b',
];

export function casesForRun(selected, tag, commit) {
  if (selected === undefined) return current;
  const historical = [sort, 'cockpit-skills-inventory-column-toggle-b'];
  assert.ok(Array.isArray(selected) && selected.length > 0);
  assert.equal(new Set(selected).size, selected.length);
  assert.ok(selected.every(id => [...current, ...historical].includes(id)));
  if (selected.some(id => historical.includes(id))) {
    assert.equal(tag, 'v14.9.2', 'Historical Skills require signed v14.9.2');
    assert.equal(commit, '8f1eaa8d8caf7671ab16fe754e8074979c65807a');
  }
  return selected;
}

export function assertNameReversal(first, second, titles) {
  assert.deepEqual([...first].sort(), [...titles].sort());
  assert.deepEqual(second, [...first].reverse());
}

export function verdictFor(selected, attempts) {
  if (attempts.some(row => row.status === 'failed')) return 'failed';
  const complete = attempts.length === selected.length &&
    selected.every(id => attempts.filter(row => row.id === id && row.status === 'passed').length === 1);
  return complete ? 'passed' : 'inconclusive';
}

// Compare multisets: extra and duplicate rows must not disappear during normalization.
export function assertCategoryInventory(actual, inventory, category) {
  const all = inventory.map(skill => skill.title).sort();
  const selected = inventory.filter(skill => skill.category === category).map(skill => skill.title).sort();
  assert.deepEqual([...actual.initial].sort(), all, 'Initial inventory membership');
  assert.deepEqual([...actual.selected].sort(), selected, 'Category inventory membership');
  assert.deepEqual([...actual.restored].sort(), all, 'Restored inventory membership');
}
