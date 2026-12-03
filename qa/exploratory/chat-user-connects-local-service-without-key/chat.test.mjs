import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, summarizeTurn } from './decide.mjs';
import { nextAction } from './model.mjs';

const address = 'http://localhost:7012/mcp/none';
const turn = { status: 'completed', result: { events: [{ type: 'tool_result', tool_name: 'probe_connector_draft' }, { type: 'completed' }] } };
const saved = { driver: 'mcp', base_url: address, auth_type: 'none' };
const receipt = { kind: 'mcp', path: '/mcp/none', host: 'localhost:7012', rpc: 'tools/list', presented: 'none', status: 200 };
const observed = { turn: summarizeTurn(turn), address, saved: [saved], tools: ['qa_local_echo'], received: [receipt] };

test('AC-3 passes a completed keyless chat verified by a fresh tool listing', () => {
  assert.equal(decide(observed).status, 'passed');
  assert.equal(decide(observed, true).deviation.row, 'C-1 credential form');
});

test('AC-3 finds a credential request in a completed turn or in pending input', () => {
  const input = { fields: [{ name: 'token', type: 'password', sensitive: true }] };
  for (const value of [
    { ...turn, result: { events: [{ type: 'elicit_request', tool_name: 'ask_user_form', input }, ...turn.result.events] } },
    { status: 'input_required', input },
    { status: 'input_required', input: { setup_url: 'http://localhost/credentials/setup' } },
  ]) {
    assert.equal(decide({ ...observed, turn: summarizeTurn(value) }).deviation.row, 'C-1 credential form');
  }
  assert.equal(summarizeTurn({ ...turn, input: { fields: [{ type: 'text', name: 'title' }] } }).credentialForm, false);
});

test('AC-3 cannot pass with missing conversation events, a stale or wrong connector, or a missing receiver readback', () => {
  for (const turn of [{ status: 'working' }, { status: 'completed', result: { events: [] } }]) {
    assert.equal(decide({ ...observed, turn: summarizeTurn(turn) }).status, 'inconclusive');
  }
  for (const patch of [
    { saved: [] }, { saved: [saved, saved] }, { saved: [{ ...saved, auth_type: 'bearer' }] },
    { saved: [{ ...saved, base_url: address + '/other' }] }, { tools: [] }, { received: [] },
    { received: [{ ...receipt, rpc: 'initialize' }] }, { received: [{ ...receipt, status: 403 }] },
    { received: [{ ...receipt, presented: 'header' }] }, { received: [{ ...receipt, host: 'localhost:7013' }] },
  ]) assert.equal(decide({ ...observed, ...patch }).status, 'failed');
});

const draft = 'start_connector_from_description';
const probe = 'probe_connector_draft';
const available = ['load_skill', draft, probe, 'ask_user_form'].map(name => ({ function: { name } }));
const message = { role: 'user', content: 'Connect my MCP server at ' + address };
const draftCall = { role: 'assistant', tool_calls: [{ id: 'd1', function: { name: draft } }] };
function model(messages, tools = available) {
  return nextAction({ messages: [message, ...messages], tools }, address);
}

test('model takes its address from the operator and leaves authentication to the Engine', () => {
  assert.equal(model([], available.slice(0, 1)).name, 'load_skill');
  assert.deepEqual(model([]), { name: draft, args: { name: 'Local chat service', driver: 'mcp', base_url: address } });
  assert.equal(nextAction({ messages: [], tools: available }, address), null);
});

test('model follows both possible sign-in recommendations returned by the Engine', () => {
  for (const name of [probe, 'ask_user_form']) {
    const toolResult = { role: 'tool', tool_call_id: 'd1', content: JSON.stringify({ next_phase: { next_suggested_tool: name } }) };
    const action = model([draftCall, toolResult]);
    assert.equal(action.name, name);
    if (name === 'ask_user_form') assert.equal(action.args.fields[0].type, 'password');
  }
});

test('AC-3 replay of the signed release changes verdict when a key prompt is expected', async () => {
  const { readFile } = await import('node:fs/promises');
  const fixture = JSON.parse(await readFile(new URL('./fixtures/observed-v13.3.0.json', import.meta.url), 'utf8'));
  assert.equal(decide(fixture.observed).status, 'passed');
  assert.equal(decide(fixture.observed, true).status, 'failed');
});

test('AC-3 cannot infer absence of forms from a truncated event list', () => {
  const partial = summarizeTurn({ status: 'completed', result: { events: [{ type: 'message' }] } });
  assert.equal(decide({ ...observed, turn: partial }).status, 'inconclusive');
});

test('AC-3 records field kinds without retaining values or credential setup URLs', () => {
  const input = { fields: [{ name: 'api_key', label: 'API key', type: 'password', sensitive: true, value: 'private' }] };
  const event = { type: 'elicit_request', tool_name: 'ask_user_form', input };
  const summary = summarizeTurn({ status: 'input_required', input: { setup_url: 'https://example.test/private' },
    result: { events: [event] } });
  assert.deepEqual(summary.events[0].form_fields, [{ name: 'api_key', type: 'password', sensitive: true }]);
  assert.equal(summary.pending_credential_setup, true);
  assert.doesNotMatch(JSON.stringify(summary), /private|example\.test/);
});

test('AC-3 rejects an extra refused request in the independent inspection', () => {
  assert.equal(decide({ ...observed, received: [receipt, { ...receipt, status: 401 }] }).status, 'failed');
});

test('the bulk readback describes the observed turn, saved connector, receiver, and first deviation', async () => {
  const { describeReadback } = await import('./decide.mjs');
  const actual = { ...observed, received: [] };
  const readback = describeReadback(actual, decide(actual));
  for (const value of ['completed', '2 events', 'credential form=false', address, 'mcp/none',
                       'qa_local_echo', 'tools/list receipts=[]', 'C-5 fresh keyless listing at receiver']) {
    assert.ok(readback.includes(value), readback);
  }
});
