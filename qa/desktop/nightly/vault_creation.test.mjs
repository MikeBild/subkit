import test from 'node:test';
import assert from 'node:assert/strict';
import { creationMatches } from './vault_creation.mjs';

const chat = 'fixture-chat';
const frame = (event, body) => 'event: ' + event + '\r\ndata: ' + JSON.stringify(body) + '\r\n\r\n';
const started = frame('conversation_started', { conversation_id: chat });
const outcome = frame('outcome', { conversation: { id: chat } });
test('the creation response identifies the opened conversation in JSON or in the Cockpit stream', () => {
  assert.ok(creationMatches('application/json', JSON.stringify({ conversation: { id: chat } }), chat));
  assert.ok(creationMatches('text/event-stream; charset=utf-8', started + outcome, chat));
  for (const stream of [outcome, started + frame('outcome', {conversation: {id: 'other'}}),
    started + frame('error', {code: 'failed'}), 'data: invalid\n\n']) {
    assert.equal(creationMatches('text/event-stream', stream, chat), false);
  }
});
