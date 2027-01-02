import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingPayment } from './vault_pending.mjs';

const page = { evaluate: (look, chat) => look(chat) };
const payment = { id: 'p1', conversation_id: 'chat' };

test('bug #1835: the wait goes on until the payment of this chat exists', async t => {
  const answers = [[], [{ id: 'p0', conversation_id: 'other' }], [payment]];
  const list = t.mock.method(globalThis, 'fetch', async () => Response.json({ items: answers.shift() }));
  assert.deepEqual(await pendingPayment(page, 'chat', { polling: 1 }), payment);
  assert.equal(list.mock.callCount(), 3);
});

test('bug #1835: no payment and an unreadable list both end the wait with their reason', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [] }));
  await assert.rejects(pendingPayment(page, 'chat', { timeout: 5, polling: 1 }), /no pending payment/);
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(pendingPayment(page, 'chat', { polling: 1 }), /payment list unavailable/);
});
