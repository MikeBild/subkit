import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FIXTURE } from './stdio-journey.mjs';

test('the Desktop command can identify its start journal in the Arguments field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stdio-test-'));
  try {
    const journal = join(dir, 'starts.jsonl');
    execFileSync(process.execPath, [FIXTURE, '--start-journal', journal], { env: {}, input: '' });
    const record = JSON.parse(readFileSync(journal, 'utf8'));
    assert.ok(record.pid > 0);
    assert.deepEqual(record.argv, ['--start-journal', journal]);
  } finally { rmSync(dir, { recursive: true }); }
});
