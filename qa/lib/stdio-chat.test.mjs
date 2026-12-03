import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as chat from '../exploratory/chat-user-reviews-stdio-command-before-start/journey.mjs';

const line = '/usr/bin/node /fixtures/env-dump.mjs qa-123';
const pending = { id: 'question-a', prompt: { intent_kind: 'confirm_local_command', question: 'Allow this command?\nCommand: ' + line } };
const observed = { pending, requestedId: 'question-a', line, starts: 0, pids: [],
  confirmedBy: 'owner', ownerId: 'owner', approvedStarts: 1 };

test('AC-7: chat must pause on this command until its owner answers the same question', () => {
  assert.equal(chat.firstDeviation(observed), null);
  for (const change of [
    { pending: null }, { requestedId: 'question-b' }, { line: line + ' extra' },
    { pending: { ...pending, prompt: { ...pending.prompt, intent_kind: 'other' } } },
    { starts: 1 }, { pids: [10] }, { approvedStarts: 0 }, { confirmedBy: null },
  ]) assert.ok(chat.firstDeviation({ ...observed, ...change }));
  assert.ok(chat.firstDeviation(observed, true));
  assert.equal(chat.firstDeviation({ ...observed, starts: 1, pending: null, approvedStarts: 0 }, true), null);
});
