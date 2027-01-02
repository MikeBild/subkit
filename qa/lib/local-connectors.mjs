// Shared parts of the QA-9 local-connector journeys (SubKit 13.3.0, "Connect local services"):
// synthetic HTTP services on loopback addresses that log every request they receive (the
// independent channel of the journeys), the chapter's source URL at the pinned commit, and the
// operator's connector calls on the Engine HTTP API.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
// Verdicts and local fixtures do not need a launched subject or its generated pin.
const pinnedCommit = () => JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url), 'utf8')).commit;

export const CHAPTER_PATH = 'apps/engine/src/http/reference/local-servers.en.md';
export function sourceUrl(line, path = CHAPTER_PATH, commit = pinnedCommit()) {
  return `https://github.com/MikeBild/subkit/blob/${commit}/${path}#L${line}`;
}
/** Fetch once per file. A missing citation is an evidence gap handled by runJourney. */
export async function quotedSourceUrls(path, quotes, { commit = pinnedCommit(), fetchSource = fetch } = {}) {
  const response = await fetchSource(`https://raw.githubusercontent.com/MikeBild/subkit/${commit}/${path}`, {
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 200) throw new Error(`Cannot read ${path} at ${commit}: HTTP ${response.status}`);
  const lines = (await response.text()).split('\n');
  return quotes.map(quote => {
    const index = lines.findIndex(line => line.includes(quote));
    if (index < 0) throw new Error(`Quote missing from ${path} at ${commit}: ${quote}`);
    return sourceUrl(index + 1, path, commit);
  });
}
/** Product expectation and asserting QA line have different repositories and revisions. */
export function operatorEvidence(id, expectedSource, results = process.env.QA_RESULTS) {
  const path = `qa/exploratory/${id}/journey.mjs`;
  const lines = readFileSync(new URL('../../' + path, import.meta.url), 'utf8').split('\n');
  const anchor = lines.findIndex(text => text.trim() === '// Source proof for the run receipt.');
  const commit = readFileSync(join(results, 'qa-commit.txt'), 'utf8').trim();
  if (anchor < 0 || !/^[0-9a-f]{40}$/.test(commit)) throw new Error('Cannot locate the executed QA verdict for ' + id);
  const line = anchor + 2;
  return {
    persona: 'Workspace administrator',
    expected_source: expectedSource,
    source_proof: { path, line, excerpt: lines[line - 1].trim(),
      url: `https://github.com/MikeBild/subkit/blob/${commit}/${path}#L${line}` },
  };
}

export const now = () => new Date().toISOString();

/** The URL origin of a host and port as a connector address (IPv6 in brackets). */
export const originFor = (host, port) => `http://${host.includes(':') ? `[${host}]` : host}:${port}`;

/** Requests of one run: those whose path carries `/qa/<marker>/`. */
export const hitsFor = (requests, marker) => requests.filter(r => r.path.startsWith(`/qa/${marker}/`));

/** The complete receiver log of one operation, unfiltered: every entry logged from its start until
 * `settleMs` after its answer, so that a request still in flight lands in its own window and never
 * in the next operation's. Fixtures log a request before they answer it. */
export async function within(log, operation, settleMs = 250) {
  const start = log.length;
  const result = await operation();
  await delay(settleMs);
  return { result, hits: log.slice(start) };
}

/** `within` for several receivers at once: one complete window per log, same operation. */
export async function withinEach(logs, operation, settleMs = 250) {
  const starts = logs.map(log => log.length);
  const result = await operation();
  await delay(settleMs);
  return { result, hits: logs.map((log, i) => log.slice(starts[i])) };
}

/** Tri-state evidence: true, false, or null when an evidence window was not recorded. */
export const all = (...checks) => checks.includes(false) ? false : checks.every(c => c === true) ? true : null;
/** The verdict of tri-state checks: any false fails; a missing window leaves the run inconclusive. */
export const verdictOf = (...checks) => ({ true: 'passed', false: 'failed', null: 'inconclusive' })[String(all(...checks))];
/** A recorded window (`within`) of a leg, else null. */
export const windowOf = (leg, name) => Array.isArray(leg?.[name]) ? leg[name] : null;
/** A connection probe counts as succeeded only when its own receiver logged its request inside the
 * probe's window: false when the Engine reports no success or the window is empty or wrong, null when
 * the window is missing (legacy receipt). Later operations' requests never satisfy it. */
export function probeReached(engineOk, window, evidence) {
  if (!engineOk) return false;
  if (window === null) return null;
  return window.length > 0 && evidence(window) === true;
}

/** Retain an event for every request. Omit credentials, query values and RPC parameters. */
export function receiverTrace(requests) {
  return requests.map(({ method, path, query, body }) => ({
    method, path, ...(query ? { query: true } : {}), ...(body?.method !== undefined ? { rpc: body.method } : {}),
  }));
}

/** The receiver saw exactly these GETs in order. A second hit or a query is a different request. */
export function exactGets(hits, paths) {
  return Array.isArray(hits) && hits.length === paths.length &&
    paths.every((path, i) => hits[i]?.method === 'GET' && hits[i].path === path && !hits[i].query);
}

/** One streamable HTTP inspection: initialize, initialized notification, tools/list.
 * The client can also open its GET stream while discovery is in progress. */
export function mcpDiscoveryRequests(hits, path) {
  if (!Array.isArray(hits) || !hits.every(h => h?.path === path && !h.query)) return false;
  const posts = hits.filter(h => h.method === 'POST');
  const streams = hits.filter(h => h.method === 'GET' && h.rpc == null);
  const methods = ['initialize', 'notifications/initialized', 'tools/list'];
  return streams.length <= 1 && hits.length === streams.length + methods.length &&
    posts.length === methods.length && methods.every((rpc, i) => posts[i].rpc === rpc);
}

/** The same inspection, optionally opened by one `server/discover` that the server does not support. */
export function mcpDiscoveryWithFallback(hits, path) {
  const rows = receiverTrace(hits);
  if (rows[0]?.rpc !== 'server/discover') return mcpDiscoveryRequests(rows, path);
  const [first, ...rest] = rows;
  return first.method === 'POST' && first.path === path && !first.query &&
    rest[0]?.rpc === 'initialize' && rest[1]?.rpc === 'notifications/initialized' &&
    mcpDiscoveryRequests(rest, path);
}

/** The access key id of an AWS SigV4 `Authorization` header (`… Credential=<id>/<date>/…`), else null. */
export const sigv4AccessKey = header => {
  const value = String(header ?? '');
  return value.startsWith('AWS4-HMAC-SHA256 ') ? /(?:^|[\s,])Credential=([^/,\s]+)\//.exec(value.slice(17))?.[1] ?? null : null;
};

/** A synthetic local service on `listen` (an IP literal). Every request is logged (with its parsed
 * JSON body) before the answer; the log is what the service itself saw. `handler(request, body)` may
 * return `{status, json | text, headers}`; without one the answer is `{ok: true, service: listen}`. */
export async function startLoopbackService(listen, handler = null, { tls = null } = {}) {
  const requests = [];
  const serve = async (request, response) => {
    const url = new URL(request.url, 'http://fixture.invalid');
    let text = '';
    for await (const chunk of request) text += chunk;
    let body = null;
    if (String(request.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(text));
    else try { body = text ? JSON.parse(text) : null; } catch { body = { unparsed: text.slice(0, 200) }; }
    requests.push({ at: now(), listen, method: request.method, path: url.pathname, ...(url.search ? { query: url.search } : {}),
      host_header: request.headers.host ?? null, authorization: request.headers.authorization ? 'present' : 'absent',
      ...(sigv4AccessKey(request.headers.authorization) ? { sigv4_access_key: sigv4AccessKey(request.headers.authorization) } : {}), body });
    const answer = handler ? handler(request, body ?? {}) : { status: 200, json: { ok: true, service: listen } };
    response.writeHead(answer.status, { ...(answer.json !== undefined ? { 'content-type': 'application/json' } : {}),
      connection: 'close', ...(answer.headers ?? {}) });
    response.end(answer.json !== undefined ? JSON.stringify(answer.json) : answer.text);
  };
  const handshakes = [];
  const server = tls ? https.createServer({ key: tls.key, cert: tls.cert }, serve) : http.createServer(serve);
  if (tls) server.on('tlsClientError', error => handshakes.push({ at: now(), error: String(error.code ?? error.message) }));
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, listen, resolve));
  const { port } = server.address();
  return {
    port, requests, handshakes, origin: originFor(listen, port).replace(/^http:/, tls ? 'https:' : 'http:'),
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

/** Connector steps of the operator on the Engine HTTP API (`journey` from qa/lib/product-journey.mjs). */
export function connectorSteps(journey) {
  const { api, ok } = journey;
  /** An `http` connector without sign-in whose probe and call paths carry the run marker. */
  async function createHttp(key, { slug, baseUrl, marker }) {
    return ok('/v1/connectors', { key, method: 'POST', body: {
      name: 'QA local service ' + slug, slug, driver: 'http', auth_type: 'none', environment: 'dev', base_url: baseUrl,
      config: { probe_endpoint: { method: 'GET', path: `/qa/${marker}/probe`, expected_status: [200, 200] } } } }, [201]);
  }
  /** `POST /v1/connectors/{id}/test` (the connection check). */
  async function probe(key, id) {
    const { status, result } = await api(`/v1/connectors/${id}/test`, { key, method: 'POST' });
    return { status, body: result };
  }
  /** `POST /v1/connectors/{id}/call`, a GET to the marked call path. */
  async function call(key, id, marker) {
    const { status, result } = await api(`/v1/connectors/${id}/call`, { key, method: 'POST',
      body: { method: 'GET', path: `/qa/${marker}/call` } });
    return { status, body: result };
  }
  /** Set a global setting and wait until the effective value reads back (no restart). */
  async function setSetting(key, path, value) {
    const requested_at = now();
    const put = await api(`/v1/settings/${path}`, { key, method: 'PUT', body: { value } });
    const answered_at = now();
    let read = null;
    for (let i = 0; i < 20; i++) {
      read = await api(`/v1/settings/${path}`, { key });
      if (read.result?.value === value) break;
      await delay(250);
    }
    return { status: put.status, body: put.result, effective: read?.result?.value ?? null, requested_at, answered_at };
  }
  /** Audit entries of one action and resource since an instant, read with the given key (oldest first). */
  async function audit(key, { action, resourceId, since }) {
    const query = new URLSearchParams({ action, resource_id: resourceId, ts_from: since, limit: '50' });
    const { status, result } = await api('/v1/audit-log?' + query, { key });
    const items = (result?.items ?? []).map(e => ({ ts: e.ts, action: e.action, resource_id: e.resource_id, actor_id: e.actor_id,
      result: e.result, before: e.before ?? null, after: e.after ?? null, changes: e.changes ?? [],
      changed_fields: e.changed_fields ?? [], details: e.details ?? null }));
    return { status, items: items.sort((a, b) => a.ts.localeCompare(b.ts)) };
  }
  return { createHttp, probe, call, setSetting, audit };
}

/** A GraphQL endpoint: every POST answers `{data: {__typename: 'Query', qa: {service}}}`. */
export const graphqlHandler = listen => (request, body) => request.method !== 'POST'
  ? { status: 405, json: { errors: [{ message: 'POST only' }] } }
  : { status: 200, json: { data: { __typename: 'Query', qa: { service: listen, query: String(body.query ?? '').slice(0, 200) } } } };

export const MCP_TOOL = { name: 'qa_local_echo', description: 'Echoes a text back (QA fixture).',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } };
/** A minimal MCP server over streamable HTTP with JSON answers (protocol 2025-03-26): initialize,
 * notifications (202), ping, tools/list with MCP_TOOL, tools/call of MCP_TOOL. GET gets 405 (no SSE stream). */
export const mcpHandler = () => (request, body) => {
  if (request.method !== 'POST') return { status: 405 };
  if (body.id === undefined || body.id === null) return { status: 202 };
  const reply = result => ({ status: 200, json: { jsonrpc: '2.0', id: body.id, result }, headers: { 'mcp-session-id': 'qa-local-session' } });
  if (body.method === 'initialize') return reply({ protocolVersion: body.params?.protocolVersion ?? '2025-03-26',
    capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'qa-local-mcp', version: '1.0.0' } });
  if (body.method === 'ping') return reply({});
  if (body.method === 'tools/list') return reply({ tools: [MCP_TOOL] });
  if (body.method === 'tools/call' && body.params?.name === MCP_TOOL.name)
    return reply({ content: [{ type: 'text', text: 'echo: ' + String(body.params?.arguments?.text ?? '') }] });
  return { status: 200, json: { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'method not found' } } };
};

/** A local certificate authority and a leaf for localhost, 127.0.0.1 and ::1 (what `mkcert localhost
 * 127.0.0.1 ::1` makes) plus any further IP `addresses`, generated with openssl for one run. Returns PEM
 * strings; nothing stays on disk. */
export function makeLocalCa(name = 'QA local CA', addresses = []) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-local-ca-'));
  const ssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    ssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '2',
      '-subj', `/CN=${name}`, '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
      '-keyout', 'ca.key', '-out', 'ca.pem');
    ssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', '/CN=localhost', '-keyout', 'leaf.key', '-out', 'leaf.csr');
    writeFileSync(join(dir, 'leaf.ext'), `subjectAltName=${['DNS:localhost', 'IP:127.0.0.1', 'IP:::1', ...addresses.map(a => 'IP:' + a)].join(',')}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`);
    ssl('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'leaf.ext', '-out', 'leaf.pem');
    const read = file => readFileSync(join(dir, file), 'utf8');
    return { ca: read('ca.pem'), cert: read('leaf.pem'), key: read('leaf.key') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
