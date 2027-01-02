// Runner-only J9. These are constructed observations, never release receipts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decide } from '../exploratory/cloud-member-is-refused-local-connectors/journey.mjs';
import { onboardMember } from '../exploratory/cloud-member-is-refused-local-connectors/onboarding.mjs';
import { createJourney } from './product-journey.mjs';

const addresses = ['localhost', 'qa.localhost', '127.0.0.1', '127.0.0.2', '[::1]', 'host.docker.internal'];
const reached = (marker, address) => ({
  probe: { status: 200, body: { ok: true, status: 200 } },
  hits: [{ method: 'GET', path: '/qa/' + marker + '/probe', host_header: address + ':41001' }], elsewhere: 0,
});
const refused = address => ({
  probe: { status: 200, body: { ok: false, detail: 'private_ip_blocked: ' + address.replace(/[\[\]]/g, '') } },
  hits: [], elsewhere: 0,
});
function observation() {
  return {
    operatorTenant: 'operator', memberTenant: 'cloud', ownedTenant: 'cloud', tenantOrigin: 'self_service',
    initialSetting: { status: 200, effective: 'allow' }, explicitSetting: { status: 200, effective: 'allow' },
    targets: addresses.map((address, i) => ({
      address, marker: 'fixture-' + i, base_url: 'http://' + address + ':41001', member_base_url: 'http://' + address + ':41001',
      control: reached('fixture-' + i + '-control', address), initial: refused(address), afterAllow: refused(address),
    })),
  };
}

test('AC-3 requires the Cloud refusal on every address before and after explicit allow', () => {
  assert.equal(decide(observation()), 'passed');
  assert.equal(decide(observation(), 'reached'), 'failed');
  for (const phase of ['initial', 'afterAllow']) {
    for (const address of addresses) {
      const o = observation();
      const target = o.targets.find(t => t.address === address);
      target[phase] = reached(target.marker, target.address);
      assert.equal(decide(o), 'failed', phase + ' ' + address);
    }
  }
  const o = observation();
  for (const t of o.targets) t.initial = t.afterAllow = reached(t.marker, t.address);
  assert.equal(decide(o, 'reached'), 'passed');
});

test('AC-3 rejects unrelated errors, traffic at the receiver, and missing evidence', () => {
  for (const change of [
    row => { row.probe.body.detail = 'dns_resolution_failed: qa.localhost'; },
    row => { row.probe.body.detail = 'private_ip_blocked: another.localhost'; },
    row => { row.probe.status = 500; },
    row => { row.probe.body.ok = true; },
    row => { row.hits.push({ method: 'GET', path: '/unexpected' }); },
    row => { row.elsewhere = 1; },
  ]) {
    const o = observation();
    change(o.targets[1].afterAllow);
    assert.equal(decide(o), 'failed');
  }
  for (const change of [
    o => { o.memberTenant = o.operatorTenant; },
    o => { o.ownedTenant = null; },
    o => { o.tenantOrigin = 'self_hosted'; },
    o => { delete o.memberTenant; delete o.ownedTenant; },
    o => { o.initialSetting.effective = 'deny'; },
    o => { o.explicitSetting.status = 403; },
    o => { o.explicitSetting.effective = 'deny'; },
    o => { o.targets.pop(); },
    o => { o.targets[5] = o.targets[4]; },
    o => { o.targets[4].control.hits[0].path = '/some-other-probe'; },
    o => { o.targets[4].control.probe.body.ok = false; },
    o => { o.targets[4].control.hits[0].host_header = 'localhost:41001'; },
    o => { o.targets[4].member_base_url = 'http://localhost:41001'; },
    o => { delete o.targets[4].initial.hits; },
    o => { o.targets[4].control.hits = []; },
    o => { o.targets[4].control.elsewhere = 1; },
    o => { delete o.targets[4].afterAllow.elsewhere; },
  ]) {
    const o = observation();
    change(o);
    assert.notEqual(decide(o), 'passed');
  }
});

test('the hosted sign-in carries tenant context and CSRF and records only non-secret HTTP evidence', async t => {
  const base = 'http://127.0.0.1:3000';
  const original = process.env.QA_BASE;
  process.env.QA_BASE = base;
  t.after(() => { if (original === undefined) delete process.env.QA_BASE; else process.env.QA_BASE = original; });
  const issuer = 'http://127.0.0.1:18931';
  const tenant = { id: 'hosted-id', origin: 'self_service' };
  const session = 'subkit_session=synthetic-session';
  const pending = 'subkit_identity_registration=synthetic-pending';
  const routes = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    const method = options.method ?? 'GET';
    const headers = new Headers(options.headers);
    if (url.origin === base) routes.push(method + ' ' + url.pathname);
    switch (url.pathname) {
      case '/v1/identity/login/start':
        return url.searchParams.get('login_state') === 'secret-state'
          ? Response.redirect(issuer + '/authorize', 302)
          : new Response('<a href="/v1/identity/login/start?provider=qa-cloud&amp;login_state=secret-state">Sign in</a>');
      case '/authorize':
        assert.equal(url.origin, issuer);
        if (method === 'GET') return new Response('<input name="intent" value="secret-intent">');
        assert.equal(options.body.get('intent'), 'secret-intent');
        return Response.redirect(base + '/v1/identity/login/callback?code=secret-code', 303);
      case '/v1/identity/login/callback':
        return new Response(null, { status: 302, headers: { 'set-cookie': pending + '; HttpOnly' } });
      case '/v1/identity/onboarding':
        assert.equal(headers.get('cookie'), pending);
        if (method === 'GET') return Response.json({ email: 'cloud-member@example.test', csrf_token: 'registration-csrf' });
        assert.equal(headers.get('x-subkit-onboarding-csrf'), 'registration-csrf');
        assert.deepEqual(JSON.parse(options.body), { display_name: 'QA Cloud Member', workspace_name: 'QA Hosted Workspace', timezone: 'UTC' });
        return Response.json({ redirect_to: '/cockpit' }, { headers: { 'set-cookie': session + '; HttpOnly' } });
      case '/v1/cockpit/bootstrap':
        assert.equal(headers.get('cookie'), session);
        return Response.json({ tenant, principal: { id: 'member-id' }, csrf_token: 'member-csrf' });
      case '/v1/identity/owned-tenant':
      case '/v1/identity/api-keys':
        assert.equal(headers.get('cookie'), session);
        if (headers.get('x-subkit-tenant') !== tenant.id) return Response.json({ code: 'tenant_context_changed' }, { status: 409 });
        if (method === 'GET') return Response.json({ tenant });
        assert.equal(headers.get('x-subkit-csrf'), 'member-csrf');
        assert.equal(JSON.parse(options.body).owner_id, 'member-id');
        return Response.json({ plaintext_key: 'synthetic-member-key' }, { status: 201 });
      case '/v1/identity/whoami':
        assert.equal(headers.get('authorization'), 'Bearer synthetic-member-key');
        return Response.json({ id: 'member-id', tenant_id: tenant.id });
      default:
        throw new Error('Unexpected request ' + url.pathname);
    }
  });
  const journey = createJourney('j9-onboarding-test');
  const member = await onboardMember(journey);
  assert.equal(member.tenantId, tenant.id);
  assert.equal(member.ownedTenant, tenant.id);
  assert.equal(member.tenantOrigin, 'self_service');
  assert.deepEqual(journey.report.http.map(r => r.method + ' ' + r.path), routes);
  assert.doesNotMatch(JSON.stringify(journey.report), /secret-state|secret-code|secret-intent|synthetic-(session|pending|member-key)|registration-csrf|member-csrf/);
});
