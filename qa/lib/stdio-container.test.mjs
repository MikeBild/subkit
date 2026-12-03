import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as container from '../exploratory/container-admin-tests-stdio-connector/journey.mjs';

test('AC-4: the Docker Engine refuses a runnable command even when stdio is enabled', () => {
  const trial = { setting: 'on', http: 200, ok: false, code: 'mcp_stdio_unavailable_in_container',
    before: 1, after: 1, confirmed: true };
  assert.equal(container.firstDeviation(trial), null);
  for (const change of [{ setting: 'auto' }, { confirmed: false }, { http: 500 }, { ok: true }, { code: 'mcp_stdio_disabled' },
    { before: 0, after: 0 }, { after: 2 }]) assert.ok(container.firstDeviation({ ...trial, ...change }));
  assert.ok(container.firstDeviation(trial, true));
  assert.equal(container.firstDeviation({ ...trial, ok: true, code: null, after: 2 }, true), null);
});
