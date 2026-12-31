// UI-28: signs the operator in to a local-workspace Engine, adds a second operator with their own key, lets the
// operator act over HTTP and through the signed CLI (behind a recording loopback proxy, so every CLI request is
// claimed for the Engine-log check), runs the case and writes attempt.json.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request as forward } from 'node:http';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createJourney, now } from '../../lib/product-journey.mjs';
import { exercise, expected, id, judge } from './cases.mjs';

const { QA_BASE: base, QA_CLI: cliPath, QA_RESULTS: results, QA_RUNTIME: runtime, PATH } = process.env;
// The name becomes the operator's device label, which the Engine limits to 64 characters; the id is longer.
const journey = createJourney('ui28-cli');
const claimed = journey.report.http;
const secrets = [];
const redact = text => secrets.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), text);
const save = (name, value) => writeFileSync(join(results, name), redact(JSON.stringify(value, null, 1)) + '\n');

// The CLI talks to this proxy; it forwards to the Engine and claims each request with its status and error code.
let calls = [];
const proxy = createServer((incoming, outgoing) => {
  const target = new URL(incoming.url, base);
  const sent = forward(target, { method: incoming.method, headers: { ...incoming.headers, host: target.host } }, async reply => {
    const chunks = [];
    for await (const chunk of reply) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const row = { at: now(), method: incoming.method, path: target.pathname, status: reply.statusCode, surface: 'CLI' };
    if (reply.statusCode >= 400) {
      try { row.code = JSON.parse(body.toString('utf8')).code; } catch { /* an answer without a JSON error */ }
    }
    claimed.push(row);
    calls.push(row);
    outgoing.writeHead(reply.statusCode, reply.headers).end(body);
  });
  sent.on('error', () => outgoing.writeHead(502).end());
  incoming.pipe(sent);
});
await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
const cliUrl = 'http://127.0.0.1:' + proxy.address().port;

const home = join(runtime, 'cli-home');
mkdirSync(home, { recursive: true });
const runCli = (args, key) => new Promise(resolve => {
  calls = [];
  execFile(cliPath, args, { cwd: home, encoding: 'utf8', timeout: 260000,
    env: { PATH, HOME: home, NO_COLOR: '1', NO_UPDATE_CHECK: '1', SUBKIT_ENGINE_URL: cliUrl, SUBKIT_API_KEY: key } },
  (error, stdout, stderr) => resolve({ exit: error ? (Number.isInteger(error.code) ? error.code : null) : 0, stdout, stderr, calls }));
});

let started = now(), setup = [], row;
try {
  const people = await journey.owner();
  secrets.push(people.key, people.reader);
  assert.notEqual(people.ownerId, people.readerId, 'the second operator is a separate person');
  const keys = { operator: people.key, peer: people.reader };
  // Setup ends here: the Engine-log check covers the judged case, from this instant on.
  await wait(50);
  setup = claimed.splice(0);
  started = now();
  try {
    row = judge(await exercise({
      wait,
      request: (path, { as, ...options }) => journey.ok(path, { ...options, key: keys[as] }),
      cli: args => runCli(args, people.key),
    }));
  } catch (error) {
    row = { status: 'failed', expected, actual: String(error.message) };
  }
  row.principals = { operator: people.ownerId, peer: people.readerId };
} catch (error) {
  row = { status: 'blocked', expected, reason: 'Setup failed: ' + error.message };
} finally {
  proxy.closeAllConnections();
  await new Promise(resolve => proxy.close(resolve));
}
save(id + '.json', row);
save('setup.json', { requests: setup });
save('attempt.json', { journey: id, surface: 'Signed Linux CLI and public HTTP', started, finished: now(), http: claimed, executions: [],
  attempts: [{ id, ...row, evidence: id + '.json' }], verdict_before_log_check: row.status });
