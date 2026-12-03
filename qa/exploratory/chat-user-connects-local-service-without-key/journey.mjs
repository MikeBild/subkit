import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '../mcp-member-task/client.mjs';
import { createJourney, flipped } from '../../lib/product-journey.mjs';
import { startLocalFixture } from '../../lib/local-fixture.mjs';
import { summarizeTurn, decide, describeReadback } from './decide.mjs';
import { startModel } from './model.mjs';

export const ID = 'chat-user-connects-local-service-without-key';
const { owner, api, ok, finish, report } = createJourney(ID);
const out = process.env.QA_RESULTS;
const pin = JSON.parse(readFileSync(out + '/release.json')).product_commit;
const qaCommit = readFileSync(out + '/qa-commit.txt', 'utf8').trim();
const path = 'qa/exploratory/' + ID + '/decide.mjs';
const excerpt = "['C-1 credential form', expectCredential, turn.credentialForm]";
const line = readFileSync(new URL('./decide.mjs', import.meta.url), 'utf8').split('\n').findIndex(s => s.includes(excerpt)) + 1;
const row = { id: ID, status: 'inconclusive', persona: 'MCP operator',
  goal: 'Connect a local MCP server in chat and use it without supplying a key.',
  action: 'Start an MCP authoring conversation with the local address and poll its turn events.',
  contract: `https://github.com/MikeBild/subkit/blob/${pin}/apps/engine/src/http/reference/local-servers.en.md#L50-L59`,
  expected: '“You can also ask in the chat: ‘Connect my MCP server on localhost:8931.’ SubKit creates the same connector.” No credential form, sign-in None, working tool list.',
  source_proof: { path, line, excerpt, url: `https://github.com/MikeBild/subkit-qa/blob/${qaCommit}/${path}#L${line}` } };
report.surface = 'MCP conversation over streamable HTTP, Engine HTTP readback';
report.mcp = [];
report.model = [];

async function configureModel(key, tenantId, url) {
  assert.ok(tenantId, 'operator has a workspace');
  const tenant = '?tenant=' + encodeURIComponent(tenantId);
  const secret = 'synthetic-' + randomUUID();
  for (const [setting, value] of [
    ['llm.providers.openai.base_url', url], ['llm.providers.openai.api_key', secret],
    ['llm.provider', 'openai'], ['llm.provider' + tenant, 'openai'],
    ['llm.model' + tenant, 'gpt-4.1-mini'], ['llm.api_key' + tenant, secret],
  ]) await ok('/v1/settings/' + setting, { method: 'PUT', key, body: { value } });
  const revision = (await ok('/v1/settings', { key })).active_revision;
  assert.ok(revision, 'model settings have an active revision');
  for (let attempt = 0; attempt < 100; attempt++) {
    if (readFileSync(process.env.QA_RUNTIME + '/engine.raw', 'utf8').split('\n').some(line => {
      try { const e = JSON.parse(line); return e.action === 'revision.applied' && e.revision === revision; }
      catch { return false; }
    })) return;
    await delay(200);
  }
  throw new Error('Model configuration was not applied before the turn');
}

const services = [];
try {
  const { key, reader, ownerId, readerId, whoami } = await owner();
  assert.notEqual(ownerId, readerId);
  const author = await ok('/v1/identity/api-keys', { method: 'POST', key, body: { owner_kind: 'user', owner_id: ownerId,
    name: 'QA local connector author', scopes: ['*', 'mcp:authoring'] } }, 201);
  const initial = await ok('/v1/connectors', { key: reader });
  assert.deepEqual(initial.items, [], 'clean workspace');
  const log = out + '/receiver.jsonl';
  appendFileSync(log, '');
  const readLog = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const ipv4 = await startLocalFixture({ hosts: ['127.0.0.1'], port: 0, log, token: randomUUID() });
  services.push(ipv4);
  const port = ipv4.servers[0].address().port;
  services.push(await startLocalFixture({ hosts: ['::1'], port, log, token: randomUUID() }));
  const address = 'http://localhost:' + port + '/mcp/none';
  const model = await startModel(address, event => report.model.push({ at: new Date().toISOString(), ...event }));
  services.push(model);
  await configureModel(key, whoami.tenant_id, model.url);

  const client = new Client(process.env.QA_BASE, row.persona, author.plaintext_key, report.mcp);
  await client.initialize();
  await client.refresh();
  const start = await client.call('conversation_start', { message: 'Connect my MCP server at ' + address + '.' });
  const id = start.data?.conversation_id;
  assert.ok(id, 'MCP conversation_start must return a conversation id');
  report.conversation_id = id;
  let turn;
  for (let attempt = 0; attempt < 100; attempt++) {
    const reply = await client.call('conversation_get', { conversation_id: id });
    assert.equal(reply.data?.conversation_id, id, 'poll read back the started conversation');
    turn = summarizeTurn(reply.data);
    if (turn.status !== 'working') break;
    await delay(750);
  }
  const listed = await ok('/v1/connectors', { key: reader });
  const saved = [];
  for (const item of listed.items) {
    const { driver, base_url, auth_type } = await ok('/v1/connectors/' + item.id, { key: reader });
    saved.push({ driver, base_url, auth_type });
  }
  const beforeInspect = readLog().length;
  let tools = null;
  if (listed.items.length === 1 && saved[0].base_url === address) {
    const inspect = await api('/v1/connectors/' + listed.items[0].id + '/mcp/inspect', { method: 'POST', key: reader });
    tools = inspect.status === 200 ? inspect.result?.tools?.map(t => t.name) ?? null : null;
  }
  row.observed = { turn, address, saved, tools, received: readLog().slice(beforeInspect) };
  const actions = report.model.map(event => event.action);
  if (!actions.includes('start_connector_from_description') ||
      !(turn.credentialForm || actions.includes('probe_connector_draft') || actions.includes('ask_user_form'))) {
    row.reason = 'Model fixture did not reach a sign-in decision in the authoring conversation';
  } else {
    Object.assign(row, decide(row.observed, flipped()));
  }
} catch (error) {
  // Setup and transport failures provide no product verdict.
  row.reason = String(error.message).slice(0, 360);
} finally {
  for (const service of services.reverse()) await service.close();
  report.http.push(...report.mcp.map(call => ({ at: call.observedAt, method: 'POST', path: '/mcp', status: call.http, traceId: call.traceId })));
  row.outcome_readback = row.observed ? describeReadback(row.observed, row) : row.reason;
  finish(row);
}
