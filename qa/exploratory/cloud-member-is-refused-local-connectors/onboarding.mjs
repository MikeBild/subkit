// The member signs in through the fixture's form. Login state, authorization codes, cookies,
// the onboarding CSRF token and the member key never enter the HTTP receipt.
import { now } from '../../lib/local-connectors.mjs';

function cookieFrom(response, name) {
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0])
    .find(pair => pair.startsWith(name + '=') && pair.length > name.length + 1);
  if (!cookie) throw new Error('Sign-in response did not set the ' + name + ' cookie.');
  return cookie;
}

function linkTo(value, origin, path) {
  const url = new URL(value || '/', origin);
  if (url.origin !== origin || url.pathname !== path)
    throw new Error('Sign-in did not link to the expected ' + path + ' endpoint.');
  return url;
}

export async function onboardMember(journey) {
  const base = process.env.QA_BASE;
  const issuer = 'http://127.0.0.1:18931';
  const login = '/v1/identity/login/start';
  const onboarding = '/v1/identity/onboarding';

  async function request(url, expected, options = {}) {
    const method = options.method ?? 'GET';
    const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    if (url.origin === base)
      journey.report.http.push({ at: now(), method, path: url.pathname, status: response.status });
    if (response.status !== expected)
      throw new Error(method + ' ' + url.pathname + ' returned HTTP ' + response.status);
    return response;
  }

  const choices = await request(new URL(login, base), 200);
  const hrefs = Array.from((await choices.text()).matchAll(/href="([^"]+)"/g), match => match[1].replaceAll('&amp;', '&'));
  const href = hrefs.find(value => new URL(value, base).searchParams.get('provider') === 'qa-cloud');
  const selected = await request(linkTo(href, base, login), 302);
  const authorize = linkTo(selected.headers.get('location'), issuer, '/authorize');
  const form = await request(authorize, 200);
  const intent = (await form.text()).match(/name="intent" value="([^"]+)"/)?.[1];
  if (!intent) throw new Error('The fixture sign-in form has no intent.');
  const grant = await request(new URL('/authorize', issuer), 303, { method: 'POST', body: new URLSearchParams({ intent }) });
  const callback = await request(linkTo(grant.headers.get('location'), base, '/v1/identity/login/callback'), 302);
  const pending = { cookie: cookieFrom(callback, 'subkit_identity_registration'), origin: base };
  const registration = await journey.ok(onboarding, { headers: pending });
  if (registration.email !== 'cloud-member@example.test' || !registration.csrf_token)
    throw new Error('The pending registration does not identify the fixture member.');
  const completed = await journey.api(onboarding, { method: 'POST',
    headers: { ...pending, 'x-subkit-onboarding-csrf': registration.csrf_token }, body: {
      display_name: 'QA Cloud Member', workspace_name: 'QA Hosted Workspace', timezone: 'UTC',
      llm_provider: 'mock', llm_api_key: 'synthetic-model-key' } });
  if (completed.status !== 200) throw new Error('Onboarding returned HTTP ' + completed.status + ' ' + (completed.result?.code ?? ''));
  const session = { cookie: cookieFrom(completed.response, 'subkit_session'), origin: base };
  const bootstrap = await journey.ok('/v1/cockpit/bootstrap', { headers: session });
  const headers = { ...session, 'x-subkit-tenant': bootstrap.tenant.id };
  const owned = await journey.ok('/v1/identity/owned-tenant', { headers });
  const issued = await journey.ok('/v1/identity/api-keys', { method: 'POST',
    headers: { ...headers, 'x-subkit-csrf': bootstrap.csrf_token },
    body: { owner_kind: 'user', owner_id: bootstrap.principal.id, name: 'QA Cloud connector probe' } }, [201]);
  const key = issued.plaintext_key;
  const principal = await journey.ok('/v1/identity/whoami', { key });
  if (!key || principal.id !== bootstrap.principal.id || principal.tenant_id !== bootstrap.tenant.id)
    throw new Error('The Cloud member key did not identify the newly signed-in member.');
  return { key, tenantId: principal.tenant_id, ownedTenant: owned.tenant?.id, tenantOrigin: bootstrap.tenant.origin };
}
