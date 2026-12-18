import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { abortCase } = await import(new URL('../cli/workflow-operations/abort.mjs', import.meta.url).href);
const documents = await import(new URL('../cli/workflow-operations/documents.mjs', import.meta.url).href);
const digest = value => createHash('sha256').update(value).digest('hex');
const original = { cwd: process.cwd(), fetch: globalThis.fetch };
let dir;
let stored;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-documents-'));
  process.chdir(dir);
});
afterEach(() => { globalThis.fetch = original.fetch; });
afterAll(() => {
  process.chdir(original.cwd);
  rmSync(dir, { recursive: true, force: true });
});

// Independent HTTP content readback of whatever the fake CLI uploaded.
function serveStored(fault) {
  globalThis.fetch = async () => new Response(fault === 'stored-corrupt' ? Buffer.from('other') : stored, { status: 200 });
}

function basePorts(cases, cli, http, extra = {}) {
  return {
    admin: 'key', base: 'http://engine.test', digest, root: '/v1/executions',
    check: async (id, expected, run) => { cases.push(await abortCase(id, expected, run, String)); },
    cli: async (row, args) => {
      if (args[1] === 'upload') {
        stored = (await import('node:fs')).readFileSync(args[2]);
        return { exit: 0, stdout: JSON.stringify({ id: 'file-' + args[2] }), stderr: '' };
      }
      return cli(row, args);
    },
    http, executionId: result => JSON.parse(result.stdout).execution_id,
    outbound: (id, path, method, extras) => ({ id, path, method, ...extras }),
    workflow: async () => 'workflow', ...extra,
  };
}

async function paired(fault) {
  const cases = [];
  const calls = [];
  const runs = [];
  const fs = await import('node:fs');
  const part = name => digest(fs.readFileSync(name + '-document.bin'));
  const deliver = () => {
    const parts = { order: part('order'), receipt: part('receipt') };
    calls.push({ path: '/paired-intake', parts: fault === 'swapped' ? { order: parts.receipt, receipt: parts.order } : parts });
  };
  const cli = async (_row, args) => {
    if (fault === 'rejected') return { exit: 1, stdout: '', stderr: 'duplicate --input-file' };
    deliver();
    runs.push({ id: 'run-1', workflow_id: 'workflow', status: 'succeeded' });
    if (fault === 'two-runs') runs.push({ id: 'run-2', workflow_id: 'workflow', status: 'succeeded' });
    return { exit: 0, stdout: JSON.stringify({ execution_id: 'run-1' }), stderr: '' };
  };
  const http = async (_row, path, _expected, body) => {
    if (path.includes('?')) return { items: runs };
    if (body) { deliver(); return { execution_id: 'control', status: 'succeeded' }; }
    return { id: 'run-1', status: 'succeeded',
      input: { order: { $file: 'a' }, receipt: { $file: fault === 'same-file' ? 'a' : 'b' } } };
  };
  serveStored();
  await documents.runPairedDocuments({ ...basePorts(cases, cli, http), calls });
  return cases[0];
}

test('paired documents: distinct parts in one saved run pass', async () => {
  expect((await paired()).status).toBe('passed');
});
for (const fault of ['rejected', 'swapped', 'same-file', 'two-runs']) {
  test(`paired documents: detects ${fault}`, async () => {
    const row = await paired(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

function pipeline(fault) {
  const cases = [];
  const script = `
    const bytes = Buffer.alloc(4 * 1024 * 1024 + 17);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13 + (i >>> 8)) & 255;
    const fault = process.argv[1];
    if (fault === 'progress') process.stdout.write('Downloading 100%\\n');
    const body = fault === 'truncated' ? bytes.subarray(0, bytes.length - 17) : bytes;
    if (fault === 'corrupt') body[1024] ^= 1;
    process.stdout.write(body, () => process.exit(fault === 'exit' ? 1 : 0));`;
  const launch = () => spawn(process.execPath, ['-e', script, fault ?? 'none'], { stdio: ['ignore', 'pipe', 'pipe'] });
  serveStored(fault);
  return documents.runSlowPipelineDownload({ ...basePorts(cases, null, null), launch }).then(() => cases[0]);
}

test('slow pipeline: the whole binary on stdout passes', async () => {
  expect((await pipeline()).status).toBe('passed');
}, 30000);
for (const fault of ['progress', 'truncated', 'corrupt', 'exit', 'stored-corrupt']) {
  test(`slow pipeline: detects ${fault}`, async () => {
    const row = await pipeline(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  }, 30000);
}

async function destination(fault) {
  const cases = [];
  const fs = await import('node:fs');
  fs.rmSync('nonexistent-parent', { recursive: true, force: true });
  fs.rmSync('retrieved-receipt.txt', { force: true });
  let reads = 0;
  const cli = async (_row, args) => {
    const target = args[4];
    if (target.startsWith('nonexistent-parent/')) {
      if (fault === 'created') { fs.mkdirSync('nonexistent-parent'); writeFileSync(target, ''); }
      if (fault === 'accepted') return { exit: 0, stdout: '', stderr: '' };
      const stderr = fault === 'crash' ? 'ENOENT: no such file or directory\n    at emitError (node:events)\nBun v1.3.0'
        : fault === 'vague' ? 'download failed' : 'error: cannot write nonexistent-parent/receipt.txt: no such directory';
      return { exit: 1, stdout: '', stderr };
    }
    if (fault !== 'retry-failed') writeFileSync(target, fault === 'retry-wrong' ? 'partial' : stored);
    return { exit: fault === 'retry-failed' ? 1 : 0, stdout: '', stderr: '' };
  };
  const http = async () => ({ id: 'file', filename: 'receipt-source.txt', updated_at: fault === 'origin-changed' && reads++ ? 'later' : 'now' });
  serveStored();
  await documents.runInvalidDestinationDownload(basePorts(cases, cli, http));
  return cases[0];
}

test('invalid destination: clean refusal and exact retry pass', async () => {
  expect((await destination()).status).toBe('passed');
});
for (const fault of ['accepted', 'created', 'crash', 'vague', 'retry-failed', 'retry-wrong', 'origin-changed']) {
  test(`invalid destination: detects ${fault}`, async () => {
    const row = await destination(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

test('an unreachable engine is blocked, not a product failure', async () => {
  const cases = [];
  const http = async () => { throw Error('connect ECONNREFUSED'); };
  serveStored();
  await documents.runInvalidDestinationDownload(basePorts(cases, null, http));
  expect(cases[0].status).toBe('blocked');
});
