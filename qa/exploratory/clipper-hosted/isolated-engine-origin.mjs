import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { createServer } from 'node:https';
import { join } from 'node:path';

// The host permission covers every port of the fixture hostname, so any other
// TCP service on ::1 would also become reachable for the extension. UDP is not
// reachable by extension HTTP requests and is not considered.
function ipv6Listeners() {
  return execFileSync('ss', ['-H', '-6', '-lntu'], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map(row => row.trim().split(/\s+/).slice(0, 5))
    .filter(row => row[0] === 'tcp' && /^(?:\*|\[::\]|\[::1\]|::1|::):/.test(row[4]));
}
const portOf = row => row[4].split(':').pop();
const reachable = port => new Promise(resolve => {
  const socket = connect({ host: '::1', port: Number(port), timeout: 2000 });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => resolve(false));
});

// Opt-in for disposable hosted runners only: reject loopback IPv6 TCP to each
// pre-existing foreign listener port, then prove every one is unreachable.
async function rejectForeignIpv6(listeners) {
  if (!listeners.length || process.env.QA_CLIPPER_IPV6_ISOLATION !== 'ip6tables') return [];
  const ports = [...new Set(listeners.map(portOf))].filter(port => /^\d+$/.test(port));
  for (const port of ports) {
    execFileSync('sudo', ['-n', 'ip6tables', '-I', 'INPUT', '-i', 'lo', '-d', '::1', '-p', 'tcp',
      '--dport', port, '-j', 'REJECT', '--reject-with', 'tcp-reset'], { stdio: 'ignore' });
  }
  for (const port of ports) {
    assert.equal(await reachable(port), false, 'Foreign IPv6 loopback listener remained reachable');
  }
  return ports;
}

// `hooks.intercept(incoming, response)` may answer or drop a request before it is
// forwarded (returns true when it handled the request). Used only by suites that
// simulate an unreachable engine; the default forwards everything.
export async function isolatedEngineOrigin(runtime, backend, hooks = {}) {
  assert.match(backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  // IPv4 wildcard listeners cannot receive on ::1. Fail closed for anything
  // bound to ::1 or an IPv6 wildcard before this fixture starts.
  const foreign = await rejectForeignIpv6(ipv6Listeners());
  const before = ipv6Listeners().filter(row => !foreign.includes(portOf(row)));
  assert.deepEqual(before, [], 'IPv6 loopback is shared with another listener');
  const host = 'clipper-qa-' + randomBytes(16).toString('hex') + '.test';
  const home = join(runtime, 'browser-home');
  mkdirSync(home, { mode: 0o700 });
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: home, stdio: 'ignore' });
  run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Disposable Clipper QA CA',
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-keyout', 'ca.key', '-out', 'ca.pem']);
  run('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=' + host,
    '-addext', 'subjectAltName=DNS:' + host, '-keyout', 'server.key', '-out', 'server.csr']);
  run('openssl', ['x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
    '-CAcreateserial', '-days', '1', '-copy_extensions', 'copy', '-out', 'server.pem']);
  const ca = join(home, 'ca.pem');
  for (const relative of ['.pki/nssdb', '.local/share/pki/nssdb']) {
    const db = join(home, relative);
    mkdirSync(db, { recursive: true, mode: 0o700 });
    run('certutil', ['-N', '--empty-password', '-d', 'sql:' + db]);
    run('certutil', ['-A', '-d', 'sql:' + db, '-n', 'Disposable Clipper QA CA', '-t', 'C,,', '-i', ca]);
  }
  let origin;
  const listener = createServer({
    key: readFileSync(join(home, 'server.key')), cert: readFileSync(join(home, 'server.pem')),
  }, (incoming, response) => {
    if (incoming.headers.host !== new URL(origin).host || !/^\/(?!\/)/.test(incoming.url)) {
      response.writeHead(421).end();
      return;
    }
    if (hooks.intercept?.(incoming, response)) return;
    const upstream = request(backend + incoming.url, {
      method: incoming.method, headers: { ...incoming.headers, 'x-forwarded-proto': 'https' },
    }, result => {
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    });
    upstream.on('error', () => response.writeHead(502).end());
    incoming.pipe(upstream);
  });
  const close = async () => {
    listener.closeAllConnections();
    await new Promise(resolve => listener.close(resolve));
  };
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen({ host: '::1', port: 0, ipv6Only: true }, resolve);
  });
  const { port } = listener.address();
  origin = 'https://' + host + ':' + port;
  const verify = () => {
    const observed = ipv6Listeners().filter(row => !foreign.includes(portOf(row))).map(row => [row[0], row[4]]);
    assert.deepEqual(observed, [['tcp', '[::1]:' + port]], 'Fixture host must have only its HTTPS listener');
    return observed;
  };
  try {
    const listeners = verify();
    return {
      origin, ca, close, verify, listeners, rejectedForeignIpv6Ports: foreign,
      browser: {
        args: ['--host-resolver-rules=MAP ' + host + ' [::1]', '--no-proxy-server'],
        env: { ...process.env, HOME: home, XDG_DATA_HOME: join(home, '.local/share') },
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
