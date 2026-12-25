// Mutation check (spec quality rule) and single deviations for the pure verdict of
// workspace-admin-snoozes-and-restores-an-entry-in-step (QA-12 AC-5). The observation below is the
// one the spec promises (not from a run). Live variant: QA_FLIP_EXPECTATION=1 bash local.sh <results>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, STEPS, decide, view } from './decide.mjs';

const A = 'QA-12 snooze A';
const B = 'QA-12 snooze B';
const OTHER = 'Add your AI key';
const state = (hidden = null) => {
  const listed = [A, B, OTHER].filter(name => name !== hidden);
  return { badge: listed.length, list: listed, snoozed_section: hidden ? [hidden] : [],
    mcp: { items: listed, snoozed: hidden ? [hidden] : [] } };
};

function promised() {
  return {
    names: { a: A, b: B },
    steps: {
      before: state(), api_snooze: state(A), cockpit_restore: state(), cockpit_snooze: state(B), api_unsnooze: state(), too_long: state(),
    },
    too_long: { status: 422, code: 'snooze_too_long', message: 'A snooze lasts at most 30 days.' },
    actions: [
      { trace_id: '1', attention_key: 'connector:a|failing|needs_update' },
      { trace_id: '2', attention_key: 'connector:a|failing|needs_update' },
      { trace_id: '3', attention_key: 'connector:b|failing|needs_update' },
      { trace_id: '4', attention_key: 'connector:b|failing|needs_update' },
    ],
    keys: { a: 'connector:a|failing|needs_update', b: 'connector:b|failing|needs_update' },
    audit: ['snoozed', 'unsnoozed', 'snoozed', 'unsnoozed'].map((name, i) =>
      ({ action: 'attention.' + name, trace_id: String(i + 1), result: 'success' })).reverse(),
  };
}

test('the promised observation passes and fails with the main expectation flipped', () => {
  const verdict = decide(promised(), EXPECTATION);
  assert.equal(verdict.status, 'passed', JSON.stringify(verdict.deviation));
  assert.ok(verdict.checks.length >= STEPS.length + 2);
  const flipped = decide(promised(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-5 S-2 /);
});

test('the signed release observation passes normally and fails with the main expectation flipped', () => {
  const { observed } = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url)));
  const normal = decide(observed);
  assert.equal(normal.status, 'passed', JSON.stringify(normal.deviation));
  assert.match(decide(observed, FLIPPED).deviation.row, /^AC-5 S-2/);
});

test('view counts the badge, the list and get_attention and says where the target is', () => {
  assert.deepEqual(view(state(A), A), { badge: 2, list: 2, mcp: 2, in_list: false, in_snoozed: true, mcp_listed: false, mcp_snoozed: true,
    list_entries: [OTHER, B], snoozed_entries: [A], mcp_items: [OTHER, B], mcp_snoozed_entries: [A] });
  assert.deepEqual(view(null, A), null);
});

const deviations = [
  ['badge and list disagree before anything happens', o => { o.steps.before.badge = 4; }, /^AC-5 S-1 /],
  ['badge keeps the snoozed entry', o => { o.steps.api_snooze.badge = 3; }, /^AC-5 S-2 /],
  ['MCP still lists the snoozed entry under items', o => { o.steps.api_snooze.mcp.items.push(A); }, /^AC-5 S-2 /],
  ['Snoozed section misses the entry', o => { o.steps.api_snooze.snoozed_section = []; }, /^AC-5 S-2 /],
  ['Show again leaves the badge one short', o => { o.steps.cockpit_restore.badge = 2; }, /^AC-5 S-3 /],
  ['Cockpit Snooze does not hide B', o => { o.steps.cockpit_snooze = state(); }, /^AC-5 S-4 /],
  ['unsnooze leaves B under snoozed in MCP', o => { o.steps.api_unsnooze.mcp.snoozed = [B]; }, /^AC-5 S-5 /],
  ['31 days accepted', o => { o.too_long = { status: 200, code: null }; }, /^AC-5 N-1 /],
  ['the refused snooze still hides the entry', o => { o.steps.too_long = state(A); }, /^AC-5 S-6 /],
  ['audit misses "Snooze ended"', o => { o.audit.shift(); }, /^AC-5 A-1 /],
  ['near-match audit actions', o => { for (const e of o.audit) e.action = e.action.replace(/ed$/, '_rejected'); }, /^AC-5 A-1 /],
  ['audit action belongs to another request', o => { o.audit[0].trace_id = 'unrelated'; }, /^AC-5 A-1 /],
  ['snooze targeted the wrong entry', o => { o.actions[2].attention_key = o.keys.a; }, /^AC-5 A-1 /],
  ['audit action was denied', o => { o.audit[0].result = 'denied'; }, /^AC-5 A-1 /],
  ['refusal lost its 30-day reason', o => { o.too_long.message = 'Something went wrong'; }, /^AC-5 N-1 /],
  ['refusal replaced an untargeted entry', o => { o.steps.too_long.list[1] = 'unrelated'; }, /^AC-5 S-6 /],
  ['refusal added an unrelated snoozed entry', o => { o.steps.too_long.snoozed_section.push('unrelated'); }, /^AC-5 S-6 /],
  // Round-2 acceptance S-9: matching counts must not hide a different entry in one channel.
  ['MCP lists another entry instead of B after the API snooze', o => { o.steps.api_snooze.mcp.items = [OTHER, 'QA-12 unexpected']; }, /^AC-5 S-2 /],
  ['MCP has an extra snoozed entry after Show again', o => { o.steps.cockpit_restore.mcp.snoozed.push('QA-12 unexpected'); }, /^AC-5 S-3 /],
  ['Needs you swaps an untargeted entry after the Cockpit snooze', o => { o.steps.cockpit_snooze.list = [A, 'QA-12 unexpected']; }, /^AC-5 S-4 /],
  ['the Snoozed section holds another entry besides B', o => { o.steps.cockpit_snooze.snoozed_section.push('QA-12 unexpected'); }, /^AC-5 S-4 /],
  ['a step not recorded', o => { delete o.steps.cockpit_snooze; }, /^AC-5 S-4 /],
];
// The replays of acceptance S-9, applied to the recorded v13.4.0 run itself.
const recordedRun = () => JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
for (const [name, mutate, expected] of [
  ['MCP items replaced by an unexpected entry', o => { o.steps.api_snooze.mcp.items = ['QA-12 unexpected']; }, /^AC-5 S-2 /],
  ['an extra MCP snoozed entry after restore', o => { o.steps.cockpit_restore.mcp.snoozed.push('QA-12 unexpected'); }, /^AC-5 S-3 /],
]) {
  test(`the recorded run fails when ${name}`, () => {
    const observed = recordedRun();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, expected);
  });
}
for (const [name, mutate, expected] of deviations) {
  test(`a single deviation fails at its own row: ${name}`, () => {
    const observed = promised();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, expected);
  });
}

// Since #1703 (5f89c49ac, supersedes #1353) the Inbox rail count shows every active Inbox row,
// so it follows the active get_attention items instead of staying at zero.
test('Inbox tracks connector identity, counts every active row on the rail and preserves other MCP entries', () => {
  const observation = promised();
  observation.surface = 'inbox';
  observation.steps.api_restore_a = observation.steps.cockpit_restore;
  delete observation.steps.cockpit_restore;
  for (const snapshot of Object.values(observation.steps)) {
    snapshot.badge = snapshot.mcp.items.length;
    snapshot.list = snapshot.list.filter(name => name !== OTHER);
    snapshot.snoozed_section = [];
  }
  assert.equal(decide(observation).status, 'passed');
  assert.equal(decide(observation, FLIPPED).status, 'failed');
  for (const mutate of [
    step => { step.badge = 0; },
    step => { step.badge = 3; },
    step => { step.list = [B]; },
    step => { step.mcp.snoozed = [A]; },
    step => { step.mcp.items = [A]; },
  ]) {
    const wrong = structuredClone(observation);
    mutate(wrong.steps.cockpit_snooze);
    assert.equal(decide(wrong).status, 'failed');
  }
});
