import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const { QA_BASE, QA_RUNTIME, QA_CLI, SUBKIT_BOOTSTRAP_KEY } = process.env;
assert.equal(new URL(QA_BASE).hostname, '127.0.0.1');
const evidence = QA_RUNTIME + '/evidence';
mkdirSync(evidence, { recursive: true });
const save = (name, value) => writeFileSync(evidence + '/' + name + '.json', JSON.stringify(value, null, 2) + '\n');
const wire = [];
const cases = [];
const stage = process.argv[2];
const keyPath = QA_RUNTIME + '/personas.json';

async function api(path, key, method = 'GET', body) {
  const response = await fetch(QA_BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) wire.push({ method, path, http: response.status });
  assert.ok(response.ok, method + ' ' + path + ' HTTP ' + response.status);
  return response.json();
}

class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(QA_BASE + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { persona: this.persona, method, http: response.status, id, tool: params?.name, arguments: params?.arguments };
    wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    if (method === 'tools/call') log.response = envelope.result;
    return envelope.result;
  }
  async initialize() {
    const initial = await this.rpc('initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'subkit-qa-business-reads', version: '1.0.0' },
    });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    save('catalog-' + this.persona, { initial, tools: tools.map(({name,inputSchema}) => ({name,inputSchema})) });
  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    if (result.structuredContent) return result.structuredContent;
    const text = result.content.find(item => item.type === 'text').text;
    return JSON.parse(text);
  }
}

async function persona(admin, name, permissions) {
  const role = await api('/v1/rbac/roles', admin, 'POST', { name });
  for (const permission of permissions) {
    await api('/v1/rbac/roles/' + role.id + '/permissions', admin, 'POST', { permission });
  }
  const user = await api('/v1/identity/users', admin, 'POST', {
    email: name + '@subkit-qa.example', display_name: name, role: 'member', invite: {},
  });
  await api('/v1/identity/invites/redeem', null, 'POST', { token: user.invite.plaintext_token });
  await api('/v1/rbac/users/' + user.id + '/role', admin, 'POST', { role_id: role.id });
  const key = await api('/v1/identity/api-keys', admin, 'POST', {
    owner_kind: 'user', owner_id: user.id, name: name + ' MCP', expires_at: new Date(Date.now()+3600000).toISOString(),
  });
  return { name, id: user.id, permissions, key: key.plaintext_key };
}

async function seed() {
  const { api_key: admin } = await api('/v1/bootstrap/complete', null, 'POST', {
    token: SUBKIT_BOOTSTRAP_KEY, admin_email:'mcp-seeder@subkit-qa.example',
    tenant_name:'MCP Business QA', llm_provider:'mock', llm_api_key:'mock',
  });
  const knowledge = await persona(admin, 'knowledge-worker', ['knowledge:read','skill:propose','intake:read']);
  const reviewer = await persona(admin, 'workflow-reviewer', ['workflow:read','connector:read','audit:read']);
  const workflow = await api('/v1/workflows/drafts', admin, 'POST', { definition: {
    name:'Quartz intake review', slug:'quartz-intake-review',
    steps:[{ id:'result', kind:'transform', language:'javascript', expression:'return 41;' }],
  }});
  const connector = await api('/v1/connectors', admin, 'POST', {
    name:'Quartz inventory sandbox', slug:'quartz-inventory-sandbox', driver:'http',
    environment:'dev', base_url:'https://quartz-inventory.invalid', auth_type:'none',
  });
  const source = await api('/v1/knowledge-sources/inline', admin, 'POST', {
    name:'Quartz storage handbook', content:'# Quartz storage handbook\n\nRetain the synthetic quartz manifests for 37 days.',
  });
  const { items } = await api('/v1/audit-log?limit=100', admin);
  const event = items.find(row => row.resource_id === connector.id && row.action === 'connector.created');
  assert.ok(event, 'Fixture connector creation produced an audit row');
  const fixtures = { workflow, connector, source, event: { id:event.id, action:event.action, resource_id:event.resource_id } };
  writeFileSync(keyPath, JSON.stringify({ knowledge, reviewer, fixtures }), { mode: 0o600 });
  save('fixture', {
    roles: [knowledge,reviewer].map(({name,id,permissions}) => ({name,id,permissions})),
    workflow:workflow.workflow_id, connector:connector.id, source:source.id, audit_event:fixtures.event,
  });
}

async function check(id, persona, expected, run) {
  const row = { id, persona, expected };
  cases.push(row);
  try { row.actual = await run(); row.status = 'passed'; }
  catch (error) { row.actual = error.message; row.status = 'inconclusive'; }
}

try {
  if (stage === 'seed') await seed();
  const { knowledge, reviewer, fixtures } = JSON.parse(readFileSync(keyPath));
  const reader = new Client(knowledge.name, knowledge.key);
  const review = new Client(reviewer.name, reviewer.key);
  await reader.initialize();
  await review.initialize();
  if (stage === 'run') await journeys(reader, review, fixtures);
} finally {
  save('protocol', wire);
  save('cases', cases);
}
if (cases.some(item => item.status !== 'passed')) process.exitCode = 1;

function matching(value, predicate) {
  if (!value || typeof value !== 'object') return undefined;
  if (predicate(value)) return value;
  for (const child of Object.values(value)) {
    const found = matching(child, predicate);
    if (found) return found;
  }
}

function cli(client, args) {
  return JSON.parse(execFileSync(QA_CLI, [...args, '--json'], {
    env: { ...process.env, SUBKIT_ENGINE_URL: QA_BASE, SUBKIT_API_KEY: client.key,
      XDG_CONFIG_HOME: QA_RUNTIME + '/cli-config', SUBKIT_DEBUG_FILE: QA_RUNTIME + '/cli-debug', NO_UPDATE_CHECK: '1' },
    encoding: 'utf8', stdio: ['ignore','pipe','pipe'], timeout:25000,
  }));
}

async function journeys(reader, reviewer, { workflow, connector, source, event }) {
  await check('answer-retention-question', reader.persona,
    'A search for the retention rule returns the fixture source and text supporting the answer of 37 days.', async () => {
      const search = await reader.call('search_knowledge', { query:'manifests', limit:10 });
      const hit = matching(search, item => [item.source_id, item.knowledge_source_id, item.id].includes(source.id)
        && JSON.stringify(item).includes('37 days'));
      assert.ok(hit, 'Seeded source and answer absent from search results');
      const detail = await reader.call('get_knowledge_source', { id:source.id });
      assert.ok(matching(detail, item => item.id === source.id && item.name === 'Quartz storage handbook'));
      const independent = await api('/v1/knowledge-sources/' + source.id + '/content', reader.key);
      assert.ok(independent.documents.some(doc => doc.content.includes('37 days')));
      return { answer_days:37, knowledge_source_id:source.id, independent_content:true };
    });

  await check('review-saved-inactive-draft', reviewer.persona,
    'Find the fixture workflow by name, open its saved inactive draft, and match its version to a separate CLI history read.', async () => {
      const matches = await reviewer.call('find_workflow', { query:'Quartz intake review', limit:10 });
      assert.ok(matching(matches, item => [item.id,item.workflow_id].includes(workflow.workflow_id)), 'Fixture workflow absent from search');
      const detail = await reviewer.call('get_workflow', { id:workflow.workflow_id, include_draft:true });
      const draft = matching(detail, item => item.version_id === workflow.version_id && item.definition);
      assert.ok(draft, 'Draft not returned with its known version ID');
      assert.equal(draft.digest, workflow.digest);
      assert.equal(draft.definition.steps[0].expression, 'return 41;');
      const history = cli(reviewer, ['workflows','history',workflow.workflow_id]);
      const row = matching(history, item => [item.id,item.version_id].includes(draft.version_id));
      assert.ok(row, 'Released CLI history did not contain the same draft version');
      save('reviewer-cli-history', history);
      const independent = await api('/v1/workflows/' + workflow.workflow_id, reviewer.key);
      assert.equal(independent.current_version_id, null);
      return { workflow_id:workflow.workflow_id, version_id:draft.version_id, digest:draft.digest,
        cli_history_match:true, active_version_id:independent.current_version_id };
    });

  await check('identify-development-connector', reviewer.persona,
    'Identify the saved development connector and verify ID, driver and environment without a live probe.', async () => {
      const matches = await reviewer.call('find_connector', { query:'Quartz inventory', environment:'dev', limit:10 });
      assert.ok(matching(matches, item => [item.id,item.connector_id].includes(connector.id)), 'Fixture connector absent from search');
      const detail = await reviewer.call('get_connector', { id:connector.id });
      const record = matching(detail, item => item.id === connector.id && item.driver);
      const independent = await api('/v1/connectors/' + connector.id, reviewer.key);
      assert.ok(record, 'Connector detail absent');
      assert.deepEqual([record.id,record.driver,record.environment], [independent.id,independent.driver,independent.environment]);
      assert.equal(record.environment,'dev');
      return { connector_id:record.id, driver:record.driver, environment:record.environment, independent_read:true };
    });

  await check('trace-connector-creation', reviewer.persona,
    'Filter the audit trail for the exact connector creation and verify its actor and target by independent audit detail read.', async () => {
      const list = await reviewer.call('list_audit', { action:event.action, resource_id:event.resource_id, limit:10 });
      assert.ok(matching(list, item => item.id === event.id), 'Fixture audit event not listed');
      const detail = await reviewer.call('get_audit_entry', { id:event.id });
      const row = matching(detail, item => item.id === event.id && item.action);
      const independent = await api('/v1/audit-log/' + event.id, reviewer.key);
      assert.ok(row, 'Fixture audit detail absent');
      const values = ({action,actor_id,resource_id,result}) => ({action,actor_id,resource_id,result});
      assert.deepEqual(values(row),values(independent));
      assert.equal(row.result,'success');
      return { event_id:event.id, ...values(row), independent_read:true };
    });

  await check('record-handoff-practice', reader.persona,
    'Capture a handoff practice in Intake, attach a second observation to the same item, and find the item in a fresh CLI process.', async () => {
      const title = 'Quartz handoff check ' + crypto.randomUUID().slice(0, 8);
      const common = { kind:'practice', title, domains:[], pitfalls:[] };
      const first = await reader.call('save_learning', { ...common, body:'Compare the synthetic manifest total with the handoff sheet.' });
      const followup = new Client('knowledge-worker-followup', reader.key);
      await followup.initialize();
      const second = await followup.call('save_learning', { ...common, body:'Record the verifier initials next to the synthetic total.' });
      const firstId = (first.data ?? first).intake_item_id;
      const secondId = (second.data ?? second).intake_item_id;
      assert.ok(firstId, 'First capture did not identify the Intake item');
      assert.equal(secondId, firstId, 'Follow-up evidence did not reuse the Intake item');
      const independent = await api('/v1/intake/items/' + firstId, reader.key);
      assert.equal(independent.title, title);
      const args = ['intake','list','--category', independent.category];
      const list = cli(reader, args);
      save('knowledge-worker-cli-intake', list);
      const listed = list.items.filter(item => item.title === title);
      assert.equal(listed.length, 1, 'Released CLI should list one item for the title');
      assert.equal(listed[0].id, firstId);
      assert.ok(independent.evidence_total >= 2, 'Expected two independent sessions of evidence');
      assert.equal(independent.state, 'collected');
      return { intake_id:firstId, one_item:true, second_capture_reused_id:true,
        evidence_total:independent.evidence_total, state:independent.state, cli_list_match:true };
    });

}
