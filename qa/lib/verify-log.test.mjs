// The shared Engine-log check (qa/lib/verify-log.py), run on synthetic logs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('./verify-log.py', import.meta.url).pathname;
function check(http, logged) {
  const dir = mkdtempSync(join(tmpdir(), 'verify-log-'));
  writeFileSync(join(dir, 'attempt.json'), JSON.stringify({ started: '2026-01-01T00:00:00Z', finished: '2026-01-01T00:01:00Z',
    http, executions: [], attempts: [{ id: 'j', status: 'passed' }], verdict_before_log_check: 'passed' }));
  writeFileSync(join(dir, 'engine.raw'), logged.map(([method, path, status]) =>
    JSON.stringify({ ts: '2026-01-01T00:00:30Z', action: 'request.completed', method, path, status })).join('\n') + '\n');
  execFileSync('python3', [SCRIPT, join(dir, 'engine.raw'), dir]);
  return JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
}
const call = (method, path, status) => ({ method, path, status });

test('every claimed call matches one logged call', () => {
  assert.equal(check([call('GET', '/v1/a', 200)], [['GET', '/v1/a', 200]]).status, 'passed');
  assert.equal(check([call('GET', '/v1/a', 200)], [['GET', '/v1/a', 404]]).status, 'inconclusive');
  assert.equal(check([], [['GET', '/v1/a', 200]]).status, 'inconclusive');
});
test('a path segment the Engine log redacted matches the claimed segment, and only that segment', () => {
  const asset = '/cockpit/assets/highlighted-body-PUFBAJJF-C7_E66KI.js';
  const logged = '/cockpit/assets/***REDACTED:generic***.js';
  assert.equal(check([call('GET', asset, 200)], [['GET', logged, 200]]).status, 'passed');
  assert.equal(check([call('GET', '/cockpit/other/highlighted.js', 200)], [['GET', logged, 200]]).status, 'inconclusive');
  assert.equal(check([call('GET', '/cockpit/assets/a/b.js', 200)], [['GET', logged, 200]]).status, 'inconclusive');
  assert.equal(check([call('POST', asset, 200)], [['GET', logged, 200]]).status, 'inconclusive');
});
