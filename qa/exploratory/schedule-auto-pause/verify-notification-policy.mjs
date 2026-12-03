import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [product, journalPath, commit] = process.argv.slice(2);
assert(product && journalPath && /^[a-f0-9]{40}$/.test(commit));
const git = (...args) => execFileSync('git', ['-C', product, ...args], { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', 'HEAD'), commit);
const directory = 'apps/desktop/src/shared';
for (const name of ['attention.ts', 'i18n.ts']) {
  const path = directory + '/' + name;
  assert.equal(git('hash-object', path), git('rev-parse', commit + ':' + path));
}
const { parseAttention, planNotifications } = await import(pathToFileURL(resolve(product, directory, 'attention.ts')));
const rows = readFileSync(journalPath, 'utf8').trim().split('\n').map(JSON.parse);
const normal = rows.find(row => row.event === 'ordinary-attention-control');
const critical = rows.find(row => row.event === 'critical-breakthrough-readback');
assert(normal && critical, 'The signed Engine must supply both attention observations');
assert.equal(normal.attention.class, 'failing');
assert.notEqual(normal.attention.severity, 'critical');
assert.equal(normal.frame?.delivery, 'critical_only');
assert.equal(critical.frame.delivery, 'critical_only');
assert.equal(critical.attention.class, 'stopped');
assert.equal(critical.attention.environment, 'prod');

function plan(row, delivery) {
  const items = parseAttention({items:[row.attention]});
  assert.equal(items.length, 1);
  return planNotifications({
    items, delivery, notifiedIds: [], baselineDone: true, announce: true,
    muted: false, hintId: row.attention.id,
  });
}

const open = plan(normal, null);
const held = plan(normal, normal.frame.delivery);
const breakthrough = plan(critical, critical.frame.delivery);
assert.deepEqual(open.notify.map(item => item.id), [normal.attention.id]);
assert.deepEqual(held.notify, []);
assert.deepEqual(held.notifiedIds, []);
const breakthroughIds = breakthrough.notify.map(item => item.id);
const selected = breakthroughIds.length === 1 && breakthroughIds[0] === critical.attention.id;
assert.deepEqual(plan(critical, null).notify.map(item => item.id), [critical.attention.id]);
console.log(JSON.stringify({
  scope: 'pinned_desktop_notification_planner_on_linux_with_signed_engine_inputs',
  product_commit: commit,
  ordinary_announced_when_open: true,
  ordinary_held_when_critical_only: true,
  critical_scheduled_pause_severity: critical.attention.severity,
  critical_scheduled_pause_selected: selected,
  critical_scheduled_pause_selected_without_hold: true,
  os_notification_observed: false,
}, null, 2));

if (!selected) process.exitCode = 1;
