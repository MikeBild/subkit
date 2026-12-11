import assert from 'node:assert/strict';

const sort = 'cockpit-skills-inventory-name-sort-b';
const current = [
  'cockpit-skills-category-inventory-filter-b',
  'cockpit-skills-inventory-column-toggle-b',
  'cockpit-skills-inventory-reopen-detail-b',
  'cockpit-skills-status-inventory-group-b',
  'cockpit-skills-unicode-inventory-search-b',
];

export function casesForRun(historical, tag) {
  if (!historical) return current;
  assert.equal(tag, 'v14.9.2', 'Historical sorting requires signed v14.9.2');
  return [sort];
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
