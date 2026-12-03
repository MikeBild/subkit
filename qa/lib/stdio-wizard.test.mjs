import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as wizard from '../exploratory/cockpit-user-adds-stdio-command-for-review/journey.mjs';

test('AC-7: a command entered in the wizard is saved unconfirmed and ready for review', () => {
  const saved = { status: 201, control: true, exactConfig: true, ask: true, confirmed: false };
  assert.equal(wizard.firstDeviation(saved), null);
  for (const change of [{ status: 400 }, { control: false }, { exactConfig: false }, { ask: false }, { confirmed: true }])
    assert.ok(wizard.firstDeviation({ ...saved, ...change }));
  const rejected = { ...saved, status: 400, code: 'bad_request', fieldErrors: { base_url: ['expected string, received null'] },
    exactConfig: false, ask: false };
  assert.match(wizard.firstDeviation(rejected), /400.*base_url/);
  assert.ok(wizard.firstDeviation(saved, true));
  assert.ok(wizard.firstDeviation(rejected, true));
});
