import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

function recordSpec(id, title, step) {
  const target = process.env.QA_RUNTIME + '/evidence/spec-results.json';
  const report = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { release: process.env.QA_RELEASE_TAG, cases: [] };
  let item = report.cases.find(candidate => candidate.id === id);
  if (!item) {
    item = { id, title, steps: [] };
    report.cases.push(item);
  }
  item.steps.push(step);
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}

const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const runtime = process.env.QA_RUNTIME;

async function request(path, status, options = {}) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(30_000),
    ...options,
  });
  assert.equal(response.status, status, path);
  return response;
}

async function json(path, status, options) {
  return (await request(path, status, options)).json();
}

const auth = { Authorization: `Bearer ${key}` };

switch (process.argv[2]) {
  case 'bootstrap': {
    assert.equal((await json('/v1/bootstrap/status', 200)).pending, true);
    const result = await json('/v1/bootstrap/complete', 200, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: process.env.SUBKIT_BOOTSTRAP_KEY,
        admin_email: 'admin@subkit-qa.example',
        tenant_name: 'SubKit QA',
        ...(process.argv.includes('--without-model') ? {} : { llm_provider: 'mock', llm_api_key: 'mock' }),
      }),
    });
    assert.equal(typeof result.api_key, 'string');
    assert.ok(result.api_key.startsWith('wf_live_'), 'bootstrap returned an API key');
    let key = result.api_key;
    if (process.argv[3] === 'cockpit') {
      assert.equal(typeof result.user_id, 'string');
      const issued = await json('/v1/identity/api-keys', 201, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          owner_kind: 'user',
          owner_id: result.user_id,
          name: 'SubKit QA browser',
          expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
        }),
      });
      key = issued.plaintext_key;
      assert.equal(typeof key, 'string');
      assert.ok(key.startsWith('wf_live_'), 'issued a user-owned QA key');
    }
    writeFileSync(runtime + '/key', key, { mode: 0o600 });
    console.log('Synthetic workspace bootstrapped');
    break;
  }
  case 'http': {
    await request('/health', 200);
    await request('/ready', 200);
    const api = await json('/openapi.json', 200);
    assert.match(api.openapi, /^3\./);
    assert.ok(Object.keys(api.paths).length > 0);
    await request('/v1/identity/whoami', 401);
    const identity = await json('/v1/identity/whoami', 200, { headers: auth });
    assert.equal(typeof identity.tenant_id, 'string');
    assert.ok(identity.tenant_slug);
    recordSpec('http-operator-readiness', 'Operator checks isolated engine readiness', {
      id: 'health-ready-openapi-whoami',
      action: 'Read health, readiness, OpenAPI and tenant identity with and without a synthetic API key',
      expected: 'Health and readiness return 200, OpenAPI declares v3, unauthenticated identity returns 401, authenticated identity returns a tenant',
      actual: 'All expected status and response-shape assertions passed',
      status: 'passed',
      evidence: 'engine.jsonl'
    });
    console.log('Health, readiness, OpenAPI and authenticated tenant identity passed');
    break;
  }
  case 'mcp': {
    let session;
    let protocol;
    async function rpc(method, params, id) {
      const headers = {
        ...auth,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
        ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}),
      };
      const response = await request('/mcp', id === undefined ? 202 : 200, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
      session ||= response.headers.get('mcp-session-id');
      if (id === undefined) return;
      let body;
      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        try {
          let buffer = '';
          while (!body) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            const events = buffer.split(/\r?\n\r?\n/);
            buffer = events.pop();
            for (const event of events) {
              const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'));
              if (!data.length) continue;
              const message = JSON.parse(data.map(line => line.slice(5).trimStart()).join('\n'));
              if (message.id === id) body = message;
            }
          }
        } finally {
          await reader.cancel();
        }
      } else {
        body = await response.json();
      }
      assert.equal(body?.id, id, method + ' returned its JSON-RPC response');
      assert.ok(body.result && !body.error, method + ' returned a result');
      return body.result;
    }
    const initialized = await rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'subkit-qa', version: '1.0.0' },
    }, 1);
    protocol = initialized.protocolVersion;
    assert.equal(typeof protocol, 'string');
    await rpc('notifications/initialized', undefined);
    const tools = await rpc('tools/list', {}, 2);
    assert.ok(tools.tools.some(tool => tool.name === 'whoami'));
    const identity = await rpc('tools/call', { name: 'whoami', arguments: {} }, 3);
    assert.ok(!identity.isError && identity.content.length > 0, 'whoami succeeded');
    if (process.env.QA_MCP_SUPPLEMENT_IDENTITY === '1') {
      const text = identity.content.find(item => item.type === 'text')?.text;
      const mcp = JSON.parse(text);
      const http = await json('/v1/identity/whoami', 200, { headers: auth });
      assert.equal(protocol, '2025-03-26');
      assert.ok(http.id && http.tenant_id && http.tenant_slug);
      assert.equal(mcp.actor_id, http.id);
      assert.equal(mcp.tenant.id, http.tenant_id);
      assert.equal(mcp.tenant.slug, http.tenant_slug);
      assert.equal(mcp.product_id, http.product_id);
      writeFileSync(runtime + '/evidence/mcp-identity.json', JSON.stringify({
        initialize: { http: 200, protocol, session_established: Boolean(session) },
        initialized_notification: { http: 202 },
        tools_list: { http: 200, tool_count: tools.tools.length, whoami_present: true },
        whoami: { http: 200, principal_kind: http.kind, tenant_slug: http.tenant_slug,
          actor_matches_http: true, tenant_matches_http: true, product_matches_http: true },
      }, null, 2) + '\n', { mode: 0o600 });
    }
    recordSpec('mcp-operator-discovery', 'Operator discovers the governed MCP surface', {
      id: 'initialize-tools-whoami',
      action: 'Initialize MCP, list tools and call whoami with a synthetic tenant key',
      expected: 'A protocol version is negotiated, whoami is discoverable, and whoami returns non-error content',
      actual: 'All JSON-RPC assertions passed',
      status: 'passed',
      evidence: 'engine.jsonl'
    });
    console.log('MCP initialize, tools/list and whoami passed');
    break;
  }
  default: throw new Error('Unknown QA test');
}
