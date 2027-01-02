// UI-29: signs the operator in to a local-workspace Engine, adds a second operator with their own key, runs the selected
// cases and writes attempt.json. The signed CLI runs behind a recording loopback proxy, so every CLI request is claimed
// for the Engine-log check. Stdout and stdin belong to engine.sh: one Engine request and one JSON reply per line.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as forward } from 'node:http';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { createJourney, now } from '../../lib/product-journey.mjs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import { exercise, expected, ids, judge } from './cases.mjs';

const { QA_BASE: base, QA_CLI: cliPath, QA_ONLY, QA_RESULTS: results, QA_RUNTIME: runtime, PATH } = process.env;
const selected = QA_ONLY.split(' ');
const engineLog = join(runtime, 'engine.raw');
const storageRoot = join(runtime, 'objects');
const missingRoot = join(runtime, 'missing-storage-parent', 'objects');
const journey = createJourney('ui29-cli');
const claimed = journey.report.http;
const secrets = [];
const redact = text => secrets.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), text);
const save = (name, value) => writeFileSync(join(results, name), redact(JSON.stringify(value, null, 1)) + '\n');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// The CLI talks to this proxy; it forwards to the Engine and claims each answered request.
const proxy = createServer((incoming, outgoing) => {
  const target = new URL(incoming.url, base);
  const sent = forward(target, { method: incoming.method, headers: { ...incoming.headers, host: target.host } }, reply => {
    claimed.push({ at: now(), method: incoming.method, path: target.pathname, status: reply.statusCode, surface: 'CLI' });
    outgoing.writeHead(reply.statusCode, reply.headers);
    reply.pipe(outgoing);
  });
  sent.on('error', () => outgoing.writeHead(502).end());
  incoming.pipe(sent);
});
await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
const cliUrl = 'http://127.0.0.1:' + proxy.address().port;

const home = join(runtime, 'cli-home');
mkdirSync(home, { recursive: true });
const runCli = (args, key) => new Promise(resolve => {
  execFile(cliPath, args, { cwd: home, encoding: 'buffer', timeout: 60000,
    env: { PATH, HOME: home, NO_COLOR: '1', NO_UPDATE_CHECK: '1', SUBKIT_ENGINE_URL: cliUrl, SUBKIT_API_KEY: key } },
  (error, stdout, stderr) => resolve({ exit: error ? (Number.isInteger(error.code) ? error.code : null) : 0,
    stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8'), sha256: sha256(stdout) }));
});

// engine.sh answers each request once the Engine has stopped, is ready or has ended.
const replies = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const control = [];
let running = true;
async function engine(request) {
  const offset = statSync(engineLog).size;
  process.stdout.write(request + '\n');
  const { value } = await replies.next();
  const reply = JSON.parse(value);
  const events = readFileSync(engineLog).subarray(offset).toString('utf8').split('\n').flatMap(line => {
    try {
      const { ts, event, action, code, reason, detail } = JSON.parse(line);
      return event === 'preflight.refused' || action?.startsWith('shutdown.') ? [{ ts, event, action, code, reason, detail }] : [];
    } catch { return []; }
  });
  running = reply.ready === true;
  control.push({ at: now(), request, ...reply, events });
  return { ...reply, events };
}

async function request(path, { as, keys, ...options } = {}) {
  try {
    const { status, result } = await journey.api(path, { ...options, key: keys?.[as] });
    return { status, body: result };
  } catch (error) {
    return { status: null, body: null, error: String(error.cause?.code ?? error.message) };
  }
}

const filesBelow = root => readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));

const attempts = [];
let started = now(), setup = [], people;
try {
  people = await journey.owner();
  secrets.push(people.key, people.reader);
  assert.notEqual(people.ownerId, people.readerId, 'the second operator is a separate person');
  // File downloads with an API key follow the workspace Egress rule, which asks a person by default.
  await allowWorkspaceEgressWithKey(base, people.reader);
  // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
  await wait(50);
  setup = claimed.splice(0);
  started = now();
} catch (error) {
  for (const id of selected) attempts.push({ id, status: 'blocked', expected: expected[ids.indexOf(id)], reason: 'Setup failed: ' + redact(String(error.message)) });
}
if (attempts.length === 0) {
  const keys = { operator: people.key, peer: people.reader };
  const ports = {
    wait,
    missingRoot,
    parentExists: async () => existsSync(dirname(missingRoot)),
    file: async (name, text) => writeFileSync(join(home, name), text),
    cli: args => runCli(args, people.key),
    request: (path, options) => request(path, { ...options, keys }),
    stored: async hash => filesBelow(storageRoot).filter(path => sha256(readFileSync(path)) === hash).map(path => relative(storageRoot, path)),
    stop: () => engine('stop'),
    start: root => engine(root ? 'start ' + root : 'start'),
  };
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    // A journey that left the Engine stopped must not fail the next one.
    if (!running && !(await ports.start()).ready) {
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'The Engine did not start again after the previous journey.' });
      continue;
    }
    let row;
    try {
      row = judge(index, await exercise(index, ports));
    } catch (error) {
      row = { status: 'failed', expected: expected[index], actual: redact(String(error.message)) };
    }
    row.principals = { operator: people.ownerId, peer: people.readerId };
    save(id + '.json', row);
    attempts.push({ id, ...row, evidence: id + '.json' });
  }
}
proxy.closeAllConnections();
await new Promise(resolve => proxy.close(resolve));
const verdict = ['failed', 'blocked'].find(status => attempts.some(row => row.status === status)) ?? 'passed';
save('setup.json', { requests: setup });
save('engine-control.json', control);
save('attempt.json', { surface: 'Signed Linux CLI, public HTTP, launcher process and storage folder', started, finished: now(), http: claimed,
  executions: [], attempts, verdict_before_log_check: verdict });
process.exit(0);
