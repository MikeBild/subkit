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

// Status groups use the Cockpit labels of the Skill status. The expected group of a
// Skill comes from the independent inventory readback, never from the rendered page.
export const STATUS_GROUP_LABELS = { active: 'Active', draft: 'Draft', off: 'Off' };

export function expectedStatusGroups(inventory) {
  const groups = {};
  for (const skill of inventory) {
    const label = STATUS_GROUP_LABELS[skill.status];
    assert.ok(label, 'Unknown Skill status in inventory readback: ' + skill.status);
    (groups[label] ??= []).push({ id: skill.id, title: skill.title });
  }
  return groups;
}

const describeSkill = skill => 'Skill ' + skill.id + ' "' + skill.title + '"';
const describeRow = row => row.id === null ? 'row without one Skill name link' : describeSkill(row);

// Returns the first mismatch between the rendered groups and the expected groups, or null.
// observed: { [label]: null (region missing) | [{ id, title }] (one entry per rendered row) }.
export function statusGroupMismatch(observed, expected) {
  const labels = Object.keys(expected);
  const where = id => labels.filter(label => observed[label]?.some(row => row.id === id));
  for (const label of labels) {
    const rows = observed[label];
    if (!Array.isArray(rows)) {
      const first = expected[label][0];
      return 'Expected group ' + label + ' is missing; ' + describeSkill(first) + ' was not found in it';
    }
    for (const skill of expected[label]) {
      const matches = rows.filter(row => row.id === skill.id);
      if (matches.length === 0) {
        const elsewhere = where(skill.id);
        return describeSkill(skill) + ' is missing from group ' + label +
          (elsewhere.length ? ' (observed in ' + elsewhere.join(', ') + ')' : '');
      }
      if (matches.length > 1) return describeSkill(skill) + ' appears ' + matches.length + ' times in group ' + label;
      if (matches[0].title !== skill.title) {
        return describeSkill(skill) + ' is shown in group ' + label + ' as "' + matches[0].title + '"';
      }
    }
    for (const row of rows) {
      if (expected[label].some(skill => skill.id === row.id)) continue;
      const home = labels.find(other => expected[other].some(skill => skill.id === row.id));
      return 'Unexpected ' + describeRow(row) + ' in group ' + label +
        (home ? ' (expected in group ' + home + ')' : '');
    }
  }
  return null;
}

export function assertStatusGroups(observed, expected) {
  const mismatch = statusGroupMismatch(observed, expected);
  assert.ok(mismatch === null, mismatch ?? undefined);
}
