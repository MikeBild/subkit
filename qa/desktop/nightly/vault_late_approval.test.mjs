import assert from 'node:assert/strict';
import test from 'node:test';
import { submitLateApproval } from './vault_late_approval.mjs';

test('AC-6 the owner session reaches the expiry decision', async t => {
  const token = 'fixture-session-token';
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/v1/cockpit/bootstrap') return Response.json({ csrf_token: token });
    assert.equal(path, '/v1/vault/payments/order/approve');
    assert.equal(options.method, 'POST');
    const authorized = new Headers(options.headers).get('x-subkit-csrf') === token;
    return Response.json({ code: authorized ? 'payment_expired' : 'csrf_rejected' },
      { status: authorized ? 410 : 403 });
  });
  assert.deepEqual(await submitLateApproval('order'), { http_status: 410, code: 'payment_expired' });
});
