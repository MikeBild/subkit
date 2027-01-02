// QA-14522: signs the operator in to a local-workspace Engine, adds a second operator with their own key, lets both act
// over HTTP and through the signed CLI (behind a loopback proxy, so every CLI request is claimed for the Engine-log
// check), reads the object folder from disk, runs the selected cases and writes attempt.json.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request as forward } from 'node:http';
import { join, relative, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createJourney, now } from '../../lib/product-journey.mjs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import { exercise, expected, ids, judge } from './cases.mjs';

const { QA_BASE: base, QA_CLI: cliPath, QA_RESULTS: results, QA_RUNTIME: runtime, QA_ONLY: only, PATH } = process.env;
const selected = only ? only.split(/[ ,]+/) : ids;
for (const id of selected) assert.ok(ids.includes(id), 'unknown journey ' + id);
// The name becomes the operator's device label, which the Engine limits to 64 characters.
const journey = createJourney('qa14522-cli');
const claimed = journey.report.http;
const secrets = [];
const redact = text => secrets.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), text);
const save = (name, value) => writeFileSync(join(results, name), redact(JSON.stringify(value, null, 1)) + '\n');

// The CLI talks to this proxy; it forwards to the Engine and claims each request.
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
await new Promise(done => proxy.listen(0, '127.0.0.1', done));
const cliUrl = 'http://127.0.0.1:' + proxy.address().port;

const home = join(runtime, 'cli-home');
// Another usable folder on the same disk: the Engine could store there, so only the binding stands in the way.
// The Engine got its folder as `$QA_RUNTIME/objects`, and the runtime path holds a `..`.
const live = join(runtime, 'objects'), other = join(runtime, 'other-objects');
for (const folder of [home, other]) mkdirSync(folder, { recursive: true, mode: 0o700 });
const runCli = (args, key) => new Promise(done => {
  execFile(cliPath, args, { cwd: home, encoding: 'utf8', timeout: 60000,
    env: { PATH, HOME: home, NO_COLOR: '1', NO_UPDATE_CHECK: '1', SUBKIT_ENGINE_URL: cliUrl, SUBKIT_API_KEY: key } },
  (error, stdout, stderr) => done({ exit: error ? (Number.isInteger(error.code) ? error.code : null) : 0, stdout, stderr }));
});
// The Engine reports its folder as configured; both sides are compared as plain absolute paths.
const plainRoot = body => typeof body?.value === 'string' && body.value.startsWith('/') ? { ...body, value: resolve(body.value) } : body;
const storedFiles = root => readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name))
  .map(path => ({ path: relative(root, path), sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }));

let started = now(), setup = [], attempts;
try {
  const people = await journey.owner();
  secrets.push(people.key, people.reader);
  assert.notEqual(people.ownerId, people.readerId, 'the second operator is a separate person');
  // Downloads with an API key follow the workspace Egress rule, which asks a person by default ("When SubKit asks").
  await allowWorkspaceEgressWithKey(base, people.key);
  const keys = { operator: people.key, peer: people.reader };
  const ports = {
    wait,
    roots: { live: resolve(live), other: resolve(other) },
    request: async (path, { as, ...options }) => {
      const { status, result } = await journey.api(path, { ...options, key: keys[as] });
      return { status, body: plainRoot(result) };
    },
    cli: async (args, { as }) => {
      const run = await runCli(args, keys[as]);
      if (args[0] !== 'settings' || run.exit !== 0) return run;
      return { ...run, stdout: JSON.stringify(plainRoot(JSON.parse(run.stdout))) };
    },
    write: async (name, text) => { writeFileSync(join(home, name), text); return join(home, name); },
    disk: async root => storedFiles(root),
  };
  // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
  await wait(50);
  setup = claimed.splice(0);
  started = now();
  attempts = [];
  for (const id of selected) {
    let row;
    try {
      row = judge(id, await exercise(id, ports));
    } catch (error) {
      row = { status: 'failed', expected: expected[id], actual: String(error.message) };
    }
    attempts.push({ id, ...row, principals: { operator: people.ownerId, peer: people.readerId }, evidence: id + '.json' });
  }
} catch (error) {
  attempts = selected.map(id => ({ id, status: 'blocked', expected: expected[id], reason: 'Setup failed: ' + error.message }));
} finally {
  proxy.closeAllConnections();
  await new Promise(done => proxy.close(done));
}
for (const row of attempts) save(row.id + '.json', row);
save('setup.json', { requests: setup });
const worst = ['blocked', 'failed'].find(status => attempts.some(row => row.status === status)) ?? 'passed';
save('attempt.json', { journey: 'qa14522-cli', surface: 'Signed Linux CLI, public HTTP and filesystem', started, finished: now(), http: claimed,
  executions: [], attempts, verdict_before_log_check: worst });
