import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence/interop.json';

async function http(path, expected, options = {}) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(30_000),
    ...options,
  });
  assert.equal(response.status, expected, path);
  return response;
}
const auth = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
let session;
let protocol;
async function rpc(method, params, id) {
  const response = await http('/mcp', id === undefined ? 202 : 200, {
    method: 'POST',
    headers: {
      ...auth,
      Accept: 'application/json, text/event-stream',
      ...(session ? { 'Mcp-Session-Id': session } : {}),
      ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  session ||= response.headers.get('mcp-session-id');
  if (id === undefined) return null;
  let result;
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      while (!result) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop();
        for (const event of events) {
          const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'));
          if (!data.length) continue;
          const message = JSON.parse(data.map(line => line.slice(5).trimStart()).join('\n'));
          if (message.id === id) result = message;
        }
      }
    } finally {
      await reader.cancel();
    }
  } else {
    result = await response.json();
  }
  assert.equal(result?.id, id, method + ' response id');
  assert.ok(result.result && !result.error, method + ' result');
  return result.result;
}

const marker = crypto.randomUUID().replaceAll('-', '').slice(0, 20);
const slug = 'qa-cross-surface-' + marker;
const toolName = 'wf_' + slug;
const steps = [
  { id: 'create', action: 'Create a synthetic workflow over HTTP', expected: { slug, hasId: true } },
  { id: 'read', action: 'List workflows and locate the created record by ID and slug', expected: { matchingRecords: 1 } },
  { id: 'initialize', action: 'Negotiate a protocol version with the MCP server', expected: { versionReturned: true } },
  { id: 'discover', action: 'Find the tool for that workflow over MCP', expected: { matchingTools: 1, toolName } },
].map(step => ({ ...step, actual: null, status: 'unexecuted', evidence: [] }));
const test = { id:'cross-surface-workflow-discovery', title:'Den per HTTP erstellten Workflow über MCP wiederfinden', steps, started_at:new Date().toISOString() };
let active;
function begin(id) {
  active = steps.find(step => step.id === id);
  active.started_at = new Date().toISOString();
}
function observe(actual) {
  active.actual = actual;
  active.finished_at = new Date().toISOString();
  active.evidence = ['interop.json'];
  assert.deepEqual(actual, active.expected, active.action);
  active.status = 'passed';
}
try {
  begin('create');
  const created = await http('/v1/workflows', 201, {
    method: 'POST', headers: auth,
    body: JSON.stringify({
      name: 'QA cross-surface ' + marker, slug,
      description: 'Synthetic QA record. No external mutation.',
      input_schema: { type: 'object', additionalProperties: false },
      steps: [{ id: 'readiness', kind: 'request', method: 'GET', url: 'https://example.com/' }],
    }),
  }).then(r => r.json());
  observe({ slug: created.slug ?? null, hasId: typeof created.id === 'string' });

  begin('read');
  const listed = await http('/v1/workflows', 200, { headers: auth }).then(r => r.json());
  const records = Array.isArray(listed) ? listed : listed.items;
  const sameRecords = Array.isArray(records) ? records.filter(r => r.id === created.id && r.slug === slug) : null;
  observe({ matchingRecords: sameRecords?.length ?? null });

  begin('initialize');
  const initialized = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {},
    clientInfo: { name: 'subkit-cross-surface-qa', version: '1.0.0' },
  }, 1);
  protocol = initialized.protocolVersion;
  observe({ versionReturned: typeof protocol === 'string' && protocol.length > 0 });

  begin('discover');
  await rpc('notifications/initialized', undefined);
  const tools = await rpc('tools/list', {}, 2);
  const matches = Array.isArray(tools.tools) ? tools.tools.filter(t => t.name === toolName) : null;
  observe({ matchingTools: matches?.length ?? null, toolName: matches?.[0]?.name ?? null });
  test.status = 'passed';
  console.log('HTTP-created workflow was persisted and observed through MCP tools/list');
} catch (error) {
  active.status = error instanceof assert.AssertionError ? 'failed' : 'inconclusive';
  active.finished_at = new Date().toISOString();
  // Transport errors and earlier protocol assertions may precede the domain observation.
  active.diagnostic = error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.name;
  test.status = active.status;
  throw error;
} finally {
  test.finished_at = new Date().toISOString();
  const passed = id => steps.find(step => step.id === id).status === 'passed';
  writeFileSync(evidence, JSON.stringify({
    journey: test.id, source: 'synthetic-isolated-runner', status: test.status,
    httpCreated: passed('create'), httpListObserved: passed('read'), mcpToolObserved: passed('discover'),
    workflowIdPresent: steps[0].actual?.hasId ?? null,
  }, null, 2));
  writeFileSync(process.env.QA_RUNTIME + '/evidence/spec-results.json',
    JSON.stringify({ schema_version:1, cases:[test] }, null, 2));
}
