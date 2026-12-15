const WORKSPACE_EGRESS_ALLOW = { class: 'egress', area: 'workspace', connector_id: null, operation: null, mode: 'allow' };
const workspaceEgress = rule => (rule.class ?? 'egress') === 'egress' && rule.area === 'workspace' && !rule.connector_id && !rule.operation;

async function keyRequest(base, key, path, { method = 'GET', body, status = 200 } = {}) {
  const response = await fetch(new URL(path, base), { method, signal: AbortSignal.timeout(30000),
    headers: { authorization: 'Bearer ' + key, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  if (response.status !== status) throw new Error(method + ' ' + path + ' HTTP ' + response.status + ' ' + (result?.code ?? ''));
  return result;
}

export async function apiKeySessionCookie(base, key) {
  const chooser = await fetch(new URL('/v1/identity/login/start?redirect_to=/cockpit', base), {
    headers: { accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  const html = await chooser.text();
  const href = html.match(/<a\b[^>]*data-testid="auth-provider-api-key"[^>]*>/)?.[0].match(/href="([^"]+)"/)?.[1];
  if (!href) throw new Error('API-key sign-in is not offered: HTTP ' + chooser.status);
  const choice = new URL(href.replaceAll('&amp;', '&'), base).searchParams;
  const signIn = await fetch(new URL('/v1/identity/login/start', base), {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ provider: choice.get('provider') ?? '', login_state: choice.get('login_state') ?? '', api_key: key }),
  });
  const cookie = signIn.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  if (signIn.status !== 302 || !cookie) throw new Error('API-key sign-in failed: HTTP ' + signIn.status);
  return cookie;
}

export async function allowWorkspaceEgress({ base, prefix = '', cookie }) {
  const call = async (path, init = {}) => {
    const response = await fetch(base + prefix + path, { ...init, signal: AbortSignal.timeout(30000),
      headers: { cookie, ...init.headers } });
    const body = await response.json().catch(() => null);
    if (response.status !== 200) throw new Error((init.method ?? 'GET') + ' ' + path + ' HTTP ' + response.status + ' ' + (body?.code ?? ''));
    return body;
  };
  const { csrf_token: csrf } = await call('/v1/cockpit/bootstrap');
  const current = await call('/v1/workspace/approval-rules');
  if (current.rules.some(rule => workspaceEgress(rule) && rule.mode === 'allow')) return current;
  return call('/v1/workspace/approval-rules', { method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-subkit-csrf': csrf },
    body: JSON.stringify({ expected_tenant_id: current.tenant_id, revision: current.revision, adopt: [],
      rules: [...current.rules.filter(rule => !workspaceEgress(rule)), WORKSPACE_EGRESS_ALLOW] }) });
}

export async function allowWorkspaceEgressWithKey(base, key) {
  const caller = await keyRequest(base, key, '/v1/identity/whoami');
  if (caller.kind === 'user') return allowWorkspaceEgress({ base, cookie: await apiKeySessionCookie(base, key) });
  const admins = (await keyRequest(base, key, '/v1/identity/users')).items.filter(user => user.role === 'admin');
  const owner = admins.find(user => user.status === 'active') ?? admins[0];
  if (!owner) throw new Error('No workspace administrator can sign in to change Egress');
  const issued = await keyRequest(base, key, '/v1/identity/api-keys', { method: 'POST', status: 201, body: {
    owner_kind: 'user', owner_id: owner.id, name: 'Workspace Egress setup',
    expires_at: new Date(Date.now() + 15 * 60000).toISOString() } });
  try {
    return await allowWorkspaceEgress({ base, cookie: await apiKeySessionCookie(base, issued.plaintext_key) });
  } finally {
    await fetch(new URL('/v1/identity/api-keys/' + issued.id, base), { method: 'DELETE',
      headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(30000) });
  }
}
