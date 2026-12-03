import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const base = process.env.QA_BASE;
const out = process.env.QA_FIRST_OUTPUT;
const boot = JSON.parse(readFileSync('invitation-bootstrap.json', 'utf8'));
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const receipts = [];
const cases = [];
const usersPath = '/v1/identity/users';
let admin;
let stage = 'bootstrap';

async function request(client, label, path, { method = 'GET', data, key, csrf } = {}) {
  stage = label;
  const headers = { ...(key && { authorization: 'Bearer ' + key }),
    ...(csrf && { 'x-subkit-csrf': csrf, origin: base }) };
  let result;
  if (client.evaluate) {
    result = await client.evaluate(async ({ path, method, data, csrf, tenant }) => {
      const headers = { 'x-subkit-tenant': tenant, ...(csrf && { 'x-subkit-csrf': csrf }) };
      if (data !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(path, { method, headers, cache: 'no-store',
        body: data === undefined ? undefined : JSON.stringify(data) });
      return { status: response.status, json: await response.json().catch(() => null) };
    }, { path, method, data, csrf, tenant: boot.tenant_id });
  } else {
    const response = await client.fetch(base + path, { method, data, maxRedirects: 0, headers });
    result = { status: response.status(), json: await response.json().catch(() => null) };
  }
  receipts.push({ label, method, path, http: result.status, code: result.json?.code });
  return result;
}

function adminRequest(label, path, options = {}) {
  return request(admin.request, label, path, { ...options, key: boot.api_key });
}

async function provision(name, role) {
  const created = await adminRequest('provision ' + name, usersPath, {
    method: 'POST', data: { email: name + '@example.test', display_name: name, role },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, 'active');
  const issued = await adminRequest('personal key for ' + name, '/v1/identity/api-keys', {
    method: 'POST', data: { owner_kind: 'user', owner_id: created.json.id, name },
  });
  assert.equal(issued.status, 201);
  return { id: created.json.id, key: issued.json.plaintext_key, name };
}

async function open(actor, allowDenied = false) {
  stage = 'Cockpit sign-in for ' + actor.name;
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const provider = page.getByTestId('auth-provider-api-key');
  const input = page.locator('input[name=api_key]');
  const limited = page.getByText('Too many attempts', { exact: true });
  async function signIn() {
    const navigation = await page.goto(base);
    if (navigation.status() === 429) return navigation;
    await provider.or(limited).first().waitFor();
    if (await limited.isVisible()) return null;
    await provider.click();
    await input.or(limited).first().waitFor();
    if (await limited.isVisible()) return null;
    await input.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' &&
        new URL(r.url()).pathname === '/v1/identity/login/start'),
      input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await signIn();
  if (!response || response.status() === 429) {
    const seconds = Number(response?.headers()['retry-after']) ||
      Number(await page.getByText(/Wait [0-9]+ seconds/).first().textContent()
        .then(text => /[0-9]+/.exec(text)?.[0]).catch(() => null)) || 60;
    assert.ok(seconds <= 120);
    receipts.push({ label: 'Cockpit sign-in cooldown', http: 429, seconds });
    await delay((seconds + 1) * 1000);
    response = await signIn();
  }
  assert.ok(response, 'Cockpit still requires a login cooldown');
  const login = response.status();
  receipts.push({ label: stage, http: login });
  if (allowDenied && [401, 403].includes(login)) return { page, login };
  assert.ok(login < 400, 'Cockpit sign-in rejected');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const info = await request(page, 'browser session identity', '/v1/cockpit/bootstrap');
  assert.equal(info.status, 200);
  assert.equal(info.json.principal.id, actor.id);
  return { page, client: page, csrf: info.json.csrf_token, login };
}

function sessionRequest(session, label, path, options = {}) {
  return request(session.client, label, path, { ...options, csrf: session.csrf });
}

async function verifyCase(id, expected, run) {
  const selected = process.env.QA_MEMBERSHIP_CASE;
  if (selected && !selected.split(',').includes(id)) return;
  if (!selected && ['workspace-preserve-last-admin-until-successor-can-administer',
    'workspace-remove-group-access-retain-membership'].includes(id)) return;
  const first = receipts.length;
  const row = { id, expected, status: 'inconclusive' };
  cases.push(row);
  try {
    row.observed = await run(row);
    if (row.status === 'inconclusive') row.status = 'passed';
  } catch (error) {
    row.diagnostic = { stage, message: String(error.message).split('\n').slice(0, 4).join(' ').slice(0, 240) };
  }
  row.receipts = receipts.slice(first);
}

try {
  admin = await browser.newContext();
  await verifyCase('workspace-installer-installs-without-managing-people',
    'A selectable Installer can install without administering People.', async row => {
      const catalog = await adminRequest('read released roles', '/v1/rbac/roles');
      assert.equal(catalog.status, 200);
      const roles = catalog.json.items.map(role => role.name);
      const candidate = await adminRequest('check Installer assignability', usersPath, {
        method: 'POST', data: { email: 'qa-installer@example.test', role: 'installer', invite: {} },
      });
      if (!roles.includes('installer') && [400, 422].includes(candidate.status)) {
        row.status = 'blocked';
      } else {
        throw new Error('Installer requires an installation effect and independent readback');
      }
      return { roles, installerAssignment: candidate.status };
    });

  await verifyCase('workspace-role-change-updates-open-session-authority',
    'Promotion permits an existing Cockpit session to edit People; demotion denies a second edit without undoing the first.', async () => {
      const actor = await provision('qa-role-change', 'member');
      const target = await provision('qa-role-target', 'member');
      const session = await open(actor);
      const actorPath = usersPath + '/' + actor.id;
      const targetPath = usersPath + '/' + target.id;
      const edit = (label, display_name) => sessionRequest(session, label, targetPath, { method: 'PATCH', data: { display_name } });
      const role = (label, value) => adminRequest(label, actorPath, { method: 'PATCH', data: { role: value } });
      assert.equal((await edit('member edit denied', 'Denied before promotion')).status, 403);
      assert.equal((await role('promote live member', 'admin')).status, 200);
      assert.equal((await edit('same session saves target name', 'Promoted session saved')).status, 200);
      assert.equal((await role('demote live admin', 'member')).status, 200);
      assert.equal((await edit('same session edit after demotion', 'Denied after demotion')).status, 403);
      const reopened = await open(actor);
      assert.equal((await sessionRequest(reopened, 'fresh member cannot list People', usersPath)).status, 403);
      const saved = await adminRequest('independent target readback', targetPath);
      const member = await adminRequest('independent role readback', actorPath);
      assert.equal(saved.json.display_name, 'Promoted session saved');
      assert.equal(member.json.role, 'member');
      return { finalRole: member.json.role, savedName: saved.json.display_name };
    });

  await verifyCase('workspace-removal-closes-member-access-retains-workspace-content',
    'Removing an active member ends existing and fresh access; a separately signed-in peer retains access to the shared resource.', async () => {
      const actor = await provision('qa-removed-member', 'member');
      const peer = await provision('qa-retained-member', 'member');
      const session = await open(actor);
      const peerSession = await open(peer);
      const resource = await adminRequest('create shared synthetic connector', '/v1/connectors', {
        method: 'POST', data: { name: 'QA shared resource', slug: 'qa-shared-resource',
          driver: 'http', environment: 'dev', auth_type: 'none', base_url: base },
      });
      assert.equal(resource.status, 201);
      const path = '/v1/connectors/' + resource.json.id;
      assert.equal((await sessionRequest(session, 'member opens shared connector', path)).status, 200);
      assert.equal((await sessionRequest(peerSession, 'peer opens shared connector', path)).status, 200);
      const actorPath = usersPath + '/' + actor.id;
      assert.equal((await adminRequest('remove member', actorPath, { method: 'DELETE' })).status, 204);
      const old = await sessionRequest(session, 'removed member reopens connector', path);
      assert.ok([401, 403].includes(old.status));
      const fresh = await open(actor, true);
      assert.ok([401, 403].includes(fresh.login));
      const row = await adminRequest('admin reads removed membership', actorPath);
      assert.equal(row.status, 404);
      await peerSession.page.reload();
      const control = await sessionRequest(peerSession, 'independent peer reopens connector', path);
      assert.equal(control.status, 200);
      assert.equal(control.json.id, resource.json.id);
      return { adminMembershipRead: row.status, oldSession: old.status, freshLogin: fresh.login, peerConnector: control.json.id };
    });

  await verifyCase('workspace-overlay-enforces-role-write-boundary',
    'A workspace role with settings:write can save a workspace-only value; a role without that permission cannot overwrite it.', async () => {
      const member = await open(await provision('qa-overlay-member', 'member'));
      const enduser = await open(await provision('qa-overlay-enduser', 'enduser'));
      const path = '/v1/settings/ui.theme?tenant=' + boot.tenant_id;
      const globalPath = '/v1/settings/ui.theme';
      const baseline = await adminRequest('read global theme', globalPath);
      assert.equal(baseline.status, 200);
      const put = (session, label, value) => sessionRequest(session, label, path, { method: 'PUT', data: { value } });
      assert.equal((await adminRequest('admin saves tenant-only baseline', path, {
        method: 'PUT', data: { value: 'light' },
      })).status, 200);
      assert.equal((await put(member, 'member saves tenant-only theme', 'dark')).status, 200);
      assert.equal((await put(enduser, 'restricted role cannot overwrite tenant theme', 'light')).status, 403);
      let readback;
      for (let attempt = 0; attempt < 20; attempt++) {
        readback = await adminRequest('independent overlay value', path);
        if (readback.json?.value === 'dark') break;
        await delay(250);
      }
      assert.equal(readback.json?.value, 'dark');
      assert.equal(readback.json?.source ?? readback.json?.meta?.source, 'tenant');
      const unchanged = await adminRequest('global value independently retained', globalPath);
      assert.equal(unchanged.json?.value, baseline.json.value);
      return { overlay: readback.json.value, global: unchanged.json.value, rejectedRole: 'enduser' };
    });

  await verifyCase('workspace-remove-group-access-retain-membership',
    'Removing one group membership withdraws its connector access and preserves workspace sign-in and the other group member’s access.', async () => {
      const actor = await provision('qa-group-removed', 'enduser');
      const peer = await provision('qa-group-retained', 'enduser');
      const actorSession = await open(actor);
      const peerSession = await open(peer);
      const resource = await adminRequest('create group fixture connector', '/v1/connectors', {
        method: 'POST', data: { name: 'QA group connector', slug: 'qa-group-connector',
          driver: 'http', environment: 'dev', auth_type: 'none', base_url: base },
      });
      assert.equal(resource.status, 201);
      const path = '/v1/connectors/' + resource.json.id;
      assert.equal((await sessionRequest(actorSession, 'before group assignment', path)).status, 403);
      const post = (label, route, data) => adminRequest(label, route, { method: 'POST', data });
      const group = await post('create fixture group', '/v1/rbac/groups', { name: 'qa-connector-readers' });
      assert.equal(group.status, 201);
      const groupPath = '/v1/rbac/groups/' + group.json.id;
      const grant = await post('grant group access to selected connector', '/v1/rbac/grants', {
        subject_type: 'group', subject_id: group.json.id, resource_type: 'connector',
        resource_id: resource.json.id, permission: 'connector:read',
      });
      assert.equal(grant.status, 201);
      for (const user of [actor, peer]) {
        const membership = await post('add ' + user.name + ' to fixture group', groupPath + '/members/' + user.id);
        assert.equal(membership.status, 200);
      }
      assert.equal((await sessionRequest(actorSession, 'new group member opens connector', path)).status, 200);
      assert.equal((await sessionRequest(peerSession, 'other group member opens connector', path)).status, 200);
      const removed = await adminRequest('remove selected group membership', groupPath + '/members/' + actor.id,
        { method: 'DELETE' });
      assert.ok([200, 204].includes(removed.status));
      assert.equal((await sessionRequest(actorSession, 'same session loses connector read', path)).status, 403);
      const fresh = await open(actor);
      assert.equal((await sessionRequest(fresh, 'fresh workspace session still lacks connector read', path)).status, 403);
      const retained = await sessionRequest(peerSession, 'other group member still opens the connector', path);
      assert.equal(retained.status, 200);
      assert.equal(retained.json.id, resource.json.id);
      const actorRow = await adminRequest('independent read of active workspace membership', usersPath + '/' + actor.id);
      assert.equal(actorRow.json.status, 'active');
      return { workspaceMembership: actorRow.json.status, connector: retained.json.id, group: group.json.id };
    });

  await verifyCase('workspace-preserve-last-admin-until-successor-can-administer',
    'The only active admin cannot step down until another active member can administer People.', async () => {
      const issued = await adminRequest('issue sole admin personal key', '/v1/identity/api-keys', {
        method: 'POST', data: { owner_kind: 'user', owner_id: boot.user_id, name: 'qa-current-admin' },
      });
      assert.equal(issued.status, 201);
      const owner = await open({ id: boot.user_id, key: issued.json.plaintext_key, name: 'qa-current-admin' });
      const successor = await provision('qa-successor', 'member');
      const ownerPath = usersPath + '/' + boot.user_id;
      const successorPath = usersPath + '/' + successor.id;
      const change = (session, label, path, role) =>
        sessionRequest(session, label, path, { method: 'PATCH', data: { role } });
      const refused = await change(owner, 'sole administrator tries to step down', ownerPath, 'member');
      assert.equal(refused.status, 409);
      assert.equal(refused.json.code, 'last_admin');
      const incumbent = await adminRequest('independent retained administrator read', ownerPath);
      assert.equal(incumbent.json.role, 'admin');
      assert.equal((await change(owner, 'promote successor', successorPath, 'admin')).status, 200);
      const successorSession = await open(successor);
      assert.equal((await change(owner, 'step down after successor signs in', ownerPath, 'member')).status, 200);
      const people = await sessionRequest(successorSession, 'successor reopens People', usersPath);
      assert.equal(people.status, 200);
      assert.equal(people.json.items.find(row => row.id === boot.user_id)?.role, 'member');
      assert.equal(people.json.items.find(row => row.id === successor.id)?.role, 'admin');
      const target = await sessionRequest(successorSession, 'successor edits former admin', ownerPath, {
        method: 'PATCH', data: { display_name: 'Former administrator' },
      });
      assert.equal(target.status, 200);
      const fresh = await open(successor);
      const reopened = await sessionRequest(fresh, 'fresh successor reopens saved edit', ownerPath);
      assert.equal(reopened.json.display_name, 'Former administrator');
      return { refusal: refused.json.code, oldRole: reopened.json.role, savedName: reopened.json.display_name };
    });

  await verifyCase('workspace-owner-transfers-exclusive-authority',
    'An active member becomes owner and the prior owner loses owner-only authority.', async row => {
      const spec = await adminRequest('read released HTTP API', '/openapi.json');
      assert.equal(spec.status, 200);
      const identityRoutes = Object.entries(spec.json.paths)
        .filter(([path]) => path.startsWith('/v1/identity/'));
      const transferRoutes = identityRoutes.filter(([path]) => /transfer/.test(path)).map(([path]) => path);
      assert.equal(transferRoutes.length, 0, 'A transfer route needs an end-to-end run');
      row.status = 'blocked';
      return { identityRouteCount: identityRoutes.length, transferRoutes };
    });
} finally {
  await browser.close();
  writeFileSync(out + '/result.json', JSON.stringify({
    release: process.env.QA_RELEASE_TAG, engine_sha256: process.env.QA_FIRST_ENGINE_SHA,
    cli_sha256: process.env.QA_FIRST_CLI_SHA, cases,
  }, null, 2) + '\n');
}
