import { afterAll, beforeAll, expect, test } from 'bun:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { abortCase } = await import(new URL('../cli/workflow-operations/abort.mjs', import.meta.url).href);
const cases = await import(new URL('../cli/workflow-operations/boundaries.mjs', import.meta.url).href);
const digest = value => createHash('sha256').update(value).digest('hex');
const original = process.cwd();
let dir;

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'cli-boundaries-')); });
afterAll(() => { process.chdir(original); rmSync(dir, { recursive: true, force: true }); });

function workspace(name) {
  const path = join(dir, name);
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path);
  process.chdir(path);
}

const ok = value => ({ exit: 0, stdout: JSON.stringify(value), stderr: '' });
const reject = (status, code) => ({ status, body: { code, message: code } });
// Fake independent reader: asserts the expected status like the real port.
const reader = route => async (row, path, expected = 200, options) => {
  const reply = await route(path, options);
  row.http.push({ path, principal: 'independent-reader', status: reply.status ?? 200 });
  assert.equal(reply.status ?? 200, expected, 'Independent readback ' + path);
  return reply.body ?? reply;
};
const run = async (fn, ports) => {
  const verdicts = [];
  await fn({ check: async (id, expected, body) => { verdicts.push(await abortCase(id, expected, body, String)); }, ...ports });
  return verdicts[0];
};

async function inventory(fault) {
  const stored = [];
  const page = (limit, cursor) => {
    const start = cursor ? Number(cursor) : 0;
    const items = stored.slice(start, start + limit).map(id => ({ id }));
    const next = start + limit < stored.length ? String(start + limit) : null;
    return { items, next_cursor: next, total: stored.length };
  };
  return run(cases.runInventoryMaximumPage, {
    http: async () => { const id = 'file-' + String(stored.length).padStart(3, '0'); stored.push(id); return { id }; },
    cli: async (_row, args) => {
      const limit = Number(args[4]);
      const cursor = args[6];
      if (limit > 100 && fault !== 'cli-accepts-101') {
        return { exit: 1, stdout: JSON.stringify({ code: 'bad_request', message: 'limit must be <= 100' }), stderr: '' };
      }
      if (fault === 'cli-no-cursor') return ok({ ...page(limit), next_cursor: null });
      if (fault === 'cli-short-page' && !cursor) return ok({ ...page(99), next_cursor: '99' });
      if (fault === 'cli-duplicate-tail' && cursor) return ok({ items: [{ id: stored[0] }], next_cursor: null });
      return ok(page(limit, cursor));
    },
    readback: reader(path => {
      const query = new URLSearchParams(path.split('?')[1]);
      const limit = Number(query.get('limit'));
      if (limit > 100) return fault === 'http-accepts-101' ? page(100) : reject(400, fault === 'wrong-code' ? 'validation_failed' : 'bad_request');
      return page(limit, query.get('cursor'));
    }),
  });
}

test('inventory: refusal at 101, 100 + 1 at the maximum page passes', async () => {
  expect((await inventory()).status).toBe('passed');
});
for (const fault of ['cli-accepts-101', 'http-accepts-101', 'wrong-code', 'cli-no-cursor', 'cli-short-page', 'cli-duplicate-tail']) {
  test(`inventory: detects ${fault}`, async () => {
    const row = await inventory(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

async function windows(fault) {
  const started = [];
  const t0 = Date.parse('2026-12-19T03:00:00.120Z');
  const inside = (at, from, to) => at >= Date.parse(from) && (fault === 'inclusive-upper' ? at <= Date.parse(to) : at < Date.parse(to));
  const list = (from, to) => started.filter(run => inside(Date.parse(run.started_at), from, to));
  const cliTime = text => fault === 'offset-ignored' ? text.replace('+05:45', 'Z') : text;
  return run(cases.runOffsetWindows, {
    executionId: result => JSON.parse(result.stdout).execution_id,
    transform: (id, marker) => ({ id, marker }),
    workflow: async () => 'wf-offset',
    cli: async (_row, args) => {
      if (args[0] === 'workflows') {
        const id = 'run-' + (started.length + 1);
        started.push({ id, workflow_id: 'wf-offset', started_at: new Date(t0 + started.length * 50).toISOString() });
        return ok({ execution_id: id });
      }
      assert.match(args[3], /\+05:45$/);
      return ok(list(cliTime(args[3]), cliTime(args[5])));
    },
    readback: reader(path => {
      if (!path.includes('?')) return started.find(item => path.endsWith('/' + item.id));
      const query = new URLSearchParams(path.split('?')[1]);
      const items = list(query.get('started_from'), query.get('started_to'));
      return { items, total: items.length };
    }),
  });
}

test('offset windows: half-open UTC+05:45 windows pass', async () => {
  const row = await windows();
  expect(row.actual).toBeUndefined();
  expect(row.status).toBe('passed');
});
test('offset windows: the CLI and HTTP send the same instants', () => {
  expect(cases.offsetTime(Date.parse('2026-12-19T03:00:00.120Z'))).toBe('2026-12-19T08:45:00.120+05:45');
});
for (const fault of ['inclusive-upper', 'offset-ignored']) {
  test(`offset windows: detects ${fault}`, async () => {
    const row = await windows(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

async function expiring(fault) {
  let clock = Date.parse('2026-12-19T03:00:00Z');
  const keys = new Map();
  const valid = key => { const expires = keys.get(key); return expires !== undefined && (expires === null || clock < expires || fault === 'never-expires'); };
  let paused = 0;
  return run(cases.runExpiringKey, {
    now: () => clock,
    pause: async ms => { paused += ms; clock += ms; },
    cli: async (row, args, key) => {
      if (args[0] === 'apikeys') {
        const plaintext = 'key-' + keys.size;
        const at = args.indexOf('--expires');
        keys.set(plaintext, at < 0 ? null : Date.parse(args[at + 1]));
        row.cli.push({ args });
        return ok({ id: 'id-' + keys.size, plaintext_key: plaintext });
      }
      if (fault === 'fresh-refused' && key !== 'key-0') return { exit: 2, stdout: '', stderr: 'error: unauthorized' };
      if (valid(key)) return ok([]);
      if (fault === 'cli-exit-zero') return { exit: 0, stdout: '[]', stderr: '' };
      return { exit: 2, stdout: '', stderr: fault === 'vague' ? 'error: request failed' : 'error: unauthorized (missing_or_invalid_credentials)' };
    },
    probe: async (row, key) => {
      const status = valid(key) ? 200 : 401;
      row.http.push({ principal: 'probed-key', status });
      return { status, code: status === 401 ? 'missing_or_invalid_credentials' : null };
    },
  }).then(row => ({ row, paused }));
}

test('expiring key: expiry, authentication failure and fresh key recovery pass after the real expiry', async () => {
  const { row, paused } = await expiring();
  expect(row.status).toBe('passed');
  expect(paused).toBeGreaterThan(12_000);
  expect(row.observed.cliExits).toEqual([0, 2, 0]);
  expect(row.observed.httpStatuses).toEqual([200, 401, 200]);
});
for (const fault of ['never-expires', 'cli-exit-zero', 'vague', 'fresh-refused']) {
  test(`expiring key: detects ${fault}`, async () => {
    const { row } = await expiring(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

async function unicode(fault) {
  workspace('unicode-' + (fault ?? 'pass'));
  const name = 'Réception 50%25_日本語.csv';
  let bytes;
  return run(cases.runUnicodeDefaultDownload, {
    digest,
    cli: async (_row, args) => {
      if (args[1] === 'upload') { bytes = readFileSync(args[2]); return ok({ id: 'fid_1' }); }
      const saved = fault === 'decoded-percent' ? name.replace('%25', '%') : fault === 'ascii' ? 'Ubergabe 50%25_.csv' : name;
      writeFileSync(saved, fault === 'corrupt' ? 'x' : bytes);
      return { exit: 0, stdout: '', stderr: '' };
    },
    readback: reader((path, options) => options?.raw
      ? { headers: new Headers({ 'content-disposition': 'attachment' }), bytes }
      : { id: 'fid_1', filename: fault === 'stored-renamed' ? 'download.csv' : name }),
  });
}

test('unicode download: exact stored name and bytes pass', async () => {
  expect((await unicode()).status).toBe('passed');
});
for (const fault of ['decoded-percent', 'ascii', 'corrupt', 'stored-renamed']) {
  test(`unicode download: detects ${fault}`, async () => {
    const row = await unicode(fault);
    expect(row.status).toBe('failed');
    expect(row.actual).toBeTruthy();
  });
}

test('an unreachable engine is blocked, not a product failure', async () => {
  const row = await run(cases.runInventoryMaximumPage, {
    http: async () => { throw Error('connect ECONNREFUSED'); }, cli: async () => ok({}), readback: async () => ({}),
  });
  expect(row.status).toBe('blocked');
});
