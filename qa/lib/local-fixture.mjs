// Local synthetic service for the local-connector journeys (QA-11): one HTTP server on loopback
// that answers under /none, /bearer and /header (web service) and /mcp/<none|bearer|header> (a
// minimal streamable-HTTP MCP server) and records every request it receives in its own JSONL log. The log is the independent receiver: a connector "works" only when its request
// shows up here with the expected host and an accepted sign-in.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { protectedResourceMetadata } from './local-oauth.mjs';

// Pure decision: does a request with these headers pass the sign-in of `mode`?
// mode 'none' accepts everything; 'bearer' wants `Authorization: Bearer <token>`;
// 'header' wants `<headerName>: <token>` (header names are case-insensitive); 'oauth' wants a
// valid access token of the local authorization server (`accessOf` of qa/lib/local-oauth.mjs).
export function signInDecision(mode, headers, { token, headerName = 'x-api-key', accessOf }) {
  if (mode === 'none') return { accepted: true, presented: presentedSignIn(headers, headerName) };
  if (mode === 'bearer') {
    const value = headers.authorization ?? '';
    return { accepted: value === 'Bearer ' + token, presented: presentedSignIn(headers, headerName) };
  }
  if (mode === 'header') {
    const value = headers[headerName.toLowerCase()] ?? '';
    return { accepted: value === token, presented: presentedSignIn(headers, headerName) };
  }
  if (mode === 'oauth') {
    const access = accessOf ? accessOf(headers.authorization) : { valid: false, serial: null };
    return { accepted: access.valid, presented: presentedSignIn(headers, headerName), serial: access.serial };
  }
  return { accepted: false, presented: presentedSignIn(headers, headerName) };
}

// What kind of credential the request carried, never its value.
export function presentedSignIn(headers, headerName = 'x-api-key') {
  const kinds = [];
  if (/^Bearer\s+\S/.test(headers.authorization ?? '')) kinds.push('bearer');
  if (headers[headerName.toLowerCase()]) kinds.push('header');
  return kinds.length ? kinds.join('+') : 'none';
}

export function modeOf(path) {
  const first = String(path).split('?')[0].split('/')[1] ?? '';
  return MODES.includes(first) ? first : null;
}

const MODES = ['none', 'bearer', 'header', 'oauth'];

// Sign-in mode of an MCP path `/mcp/<mode>`, or null.
export function mcpModeOf(path) {
  const [, first, second] = String(path).split('?')[0].split('/');
  return first === 'mcp' && MODES.includes(second) ? second : null;
}

export const MCP_TOOLS = [
  { name: 'qa_local_echo', description: 'Echoes a text back (QA-11 synthetic local MCP server).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
];

// Pure answer of the MCP endpoint to one JSON-RPC message (streamable HTTP, JSON responses only):
// initialize, ping, tools/list, tools/call of the echo tool; notifications get 202 without a body.
export function mcpAnswer(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } } };
  }
  if (message.id === undefined || message.id === null) return { status: 202, body: null };
  const reply = result => ({ status: 200, body: { jsonrpc: '2.0', id: message.id, result } });
  switch (message.method) {
    case 'initialize':
      return reply({ protocolVersion: message.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
        serverInfo: { name: 'qa-local-mcp', version: '1.0.0' } });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: MCP_TOOLS });
    case 'tools/call':
      if (message.params?.name === 'qa_local_echo') {
        return reply({ content: [{ type: 'text', text: String(message.params?.arguments?.text ?? '') }] });
      }
      return { status: 200, body: { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'Unknown tool' } } };
    default:
      return { status: 200, body: { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } } };
  }
}

async function bodyOf(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

// Starts the fixture on every loopback address of `hosts` with the same port.
// `oauth` ({ issuer, accessOf } of startLocalOAuth) enables the MCP path /mcp/oauth.
export async function startLocalFixture({ hosts, port, log, token, headerName = 'x-api-key', oauth }) {
  const accessOf = oauth?.accessOf;
  const servers = [];
  const record = entry => appendFileSync(log, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
  const metadataPath = '/.well-known/oauth-protected-resource';
  const mcpHandler = async (req, res, mode) => {
    const decision = signInDecision(mode, req.headers, { token, headerName, accessOf });
    const message = req.method === 'POST' ? await bodyOf(req) : null;
    const answer = !decision.accepted ? { status: 401, body: { error: 'unauthorized' } }
      : req.method === 'POST' ? mcpAnswer(message)
        : { status: 405, body: { error: 'method_not_allowed' } };
    record({ kind: 'mcp', local_address: req.socket.localAddress, host: req.headers.host ?? null, method: req.method,
      path: req.url, mode, presented: decision.presented, ...(mode === 'oauth' ? { serial: decision.serial } : {}),
      rpc: typeof message?.method === 'string' ? message.method : null, status: answer.status });
    const challenge = mode === 'oauth' && answer.status === 401
      ? { 'www-authenticate': `Bearer resource_metadata="http://${req.headers.host}${metadataPath}/mcp/oauth"` } : {};
    res.writeHead(answer.status, { connection: 'close', ...challenge, ...(answer.status === 405 ? { allow: 'POST' } : {}),
      ...(answer.body ? { 'content-type': 'application/json' } : {}) });
    res.end(answer.body ? JSON.stringify(answer.body) : undefined);
  };
  const handler = (req, res) => {
    const pathname = req.url.split('?')[0];
    if (oauth && req.method === 'GET' && (pathname === metadataPath + '/mcp/oauth' || pathname === metadataPath)) {
      record({ kind: 'mcp-metadata', local_address: req.socket.localAddress, host: req.headers.host ?? null, method: req.method,
        path: req.url, mode: 'oauth', presented: presentedSignIn(req.headers, headerName), serial: null, status: 200 });
      res.writeHead(200, { connection: 'close', 'content-type': 'application/json' });
      return void res.end(JSON.stringify(protectedResourceMetadata(`http://${req.headers.host}/mcp/oauth`, oauth.issuer)));
    }
    const mcpMode = mcpModeOf(req.url);
    if (mcpMode) return void mcpHandler(req, res, mcpMode);
    const mode = modeOf(req.url);
    const decision = mode ? signInDecision(mode, req.headers, { token, headerName }) : { accepted: false, presented: presentedSignIn(req.headers, headerName) };
    const status = mode ? (decision.accepted ? 200 : 401) : 404;
    record({ kind: 'web', local_address: req.socket.localAddress,
      host: req.headers.host ?? null, method: req.method, path: req.url, mode, presented: decision.presented, status });
    res.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify(status === 200 ? { ok: true, mode } : { ok: false, error: status === 401 ? 'unauthorized' : 'not_found' }));
  };
  for (const host of hosts) {
    const server = createServer(handler);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    servers.push(server);
  }
  return { servers, close: () => Promise.all(servers.map(s => new Promise(r => s.close(r)))) };
}
