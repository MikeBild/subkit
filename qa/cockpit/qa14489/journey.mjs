// QA-14489: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read
// back through a channel other than the one that caused it: the Cockpit, HTTP with another person's key and
// the signed Linux CLI.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { ids, expected, judgeInvitation, judgeAuditLink, judgeBrandingDiscard, localDisplay, unicodeDraft } from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS, runtime = env.QA_RUNTIME;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  http.push({ method, path: path.split('?')[0], status: res.status });
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data };
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
const rateLimitedSignIns = [];
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : {}), args: ['--no-proxy-server'] });
  return browser;
}
/** A fresh browser context (no cookies) in a time zone; the Cockpit's own /v1 calls are recorded. */
async function freshPage(timezoneId = 'UTC') {
  const context = await (await launch()).newContext({ locale: 'en-US', timezoneId, viewport: { width: 1280, height: 900 } });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base && url.pathname.startsWith('/v1/')) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return page;
}
/** Signs a person in to the Cockpit with an API key in a fresh session and returns the page. */
async function cockpit(key, label, timezoneId = 'UTC') {
  const page = await freshPage(timezoneId);
  try {
    await page.goto(base);
    // Several fresh browser sessions from one address within a minute can meet the Engine's request limit
    // ("Wait 60 seconds, then try again"). Follow that instruction once, as a person would.
    const limited = page.getByText('Requests may be temporarily limited', { exact: false });
    const signIn = page.getByTestId('auth-provider-api-key');
    await Promise.race([signIn.waitFor(), limited.waitFor()]).catch(() => {});
    if (await limited.isVisible().catch(() => false)) {
      rateLimitedSignIns.push(label);
      await delay(65000);
      await page.goto(base);
    }
    await signIn.click();
    const field = page.locator('input[name=api_key]');
    await field.fill(key);
    await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  } catch (error) {
    await page.screenshot({ path: out + '/cockpit-sign-in-' + label + '.png' }).catch(() => {});
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    throw new Error('Cockpit sign-in at ' + new URL(page.url()).pathname + ' failed: ' + String(error.message).split('\n')[0] + ' Page: ' + text);
  }
  const skip = page.getByTestId('setup-skip').filter({ visible: true });
  if (await skip.first().waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.first().click();
    await skip.first().waitFor({ state: 'hidden' });
  }
  const principal = await page.evaluate(async () => (await (await fetch('/v1/cockpit/bootstrap')).json()).principal?.id);
  return { page, principal };
}
const testId = (page, id) => page.getByTestId(id).filter({ visible: true }).first();
const closeContext = page => page.context().close().catch(() => {});

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}
/** A synthetic person invited and redeemed over HTTP, with their own API key. */
async function account(name, role) {
  const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: {
    email: name + '@example.test', display_name: name, role, invite: {},
  } })).data;
  secrets.push(user.invite?.plaintext_token);
  await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } });
  return { id: user.id, email: name + '@example.test', name, key: await issueKey(user.id, name) };
}
const attentionItem = async (key, workflowId) => {
  const row = (await api('/v1/attention', { key, expect: 200 })).data.items
    .find(item => item.subject?.id === workflowId && item.reason === 'version_awaiting_approval');
  return row ? { id: row.id, reason: row.reason, waiting_on: row.waiting_on ?? null } : null;
};

// The invitation page's views (apps/cockpit/src/pages/invite.tsx); the first one shown names the outcome.
const INVITE_VIEWS = ['cli', 'open', 'gone', 'expired', 'invalid', 'mismatch', 'unavailable', 'unreachable', 'joined', 'signed-out'];
async function inviteView(page) {
  const any = INVITE_VIEWS.map(view => '[data-testid="invite-' + view + '"]').join(', ');
  await page.locator(any).first().waitFor().catch(() => {});
  for (const view of INVITE_VIEWS) if (await page.getByTestId('invite-' + view).isVisible().catch(() => false)) return view;
  return null;
}

// ---- Journey 1: an invited teammate becomes the delegate of an open decision ---------------------------
async function invitationJourney() {
  const setup = '/v1/identity/me/setup';
  const admin = { id: owner.user_id, key: await issueKey(owner.user_id, 'qa14489 administrator browser') };
  const facts = async () => {
    const { approver, updated_at } = (await api(setup, { key: admin.key, expect: 200 })).data;
    return { user_id: approver?.user_id ?? null, can_approve: approver?.can_approve, invitation_state: approver?.invitation ?? null,
      missing_permissions: approver?.missing_permissions, updated_at };
  };
  step('invitation: pending decision');
  // A real decision: a member's scheduled workflow whose version waits for an execution authority.
  const author = await account('qa14489-author', 'member');
  const workflow = (await api('/v1/workflows', { key: author.key, method: 'POST', expect: 201, body: {
    name: 'Synthetic inventory approval', slug: 'qa14489-inventory-approval',
    steps: [{ kind: 'transform', id: 'count', language: 'javascript', expression: 'return 17;' }],
  } })).data;
  const schedule = (await api('/v1/schedules', { key: author.key, method: 'POST', expect: 201, body: {
    workflow_id: workflow.id, cron: '0 8 1 1 *', timezone: 'UTC', execution_mode: 'dev', input: {},
  } })).data;
  const o = {};
  try {
    const waitUntil = Date.now() + 10000;
    do {
      o.baseline = await attentionItem(admin.key, workflow.id);
      if (o.baseline) break;
      await delay(400);
    } while (Date.now() < waitUntil);
    fail(o.baseline, 'the administrator has no pending decision for the workflow');
    step('invitation: prepare in Setup');
    const signedIn = await cockpit(admin.key, 'administrator');
    fail(signedIn.principal === admin.id, 'the Cockpit signed in ' + signedIn.principal + ' instead of the administrator');
    const page = signedIn.page;
    await page.goto(base + '/cockpit/settings?area=setup');
    await testId(page, 'settings-setup-change-approver').click();
    await testId(page, 'setup-approver-teammate').click();
    await testId(page, 'setup-approver-email').fill('qa14489-new-teammate@example.test');
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === setup),
      testId(page, 'setup-approver-apply').click(),
    ]);
    o.saveHttp = saved.status();
    const linkField = page.getByTestId('setup-invitation-link');
    await linkField.waitFor();
    const link = new URL(await linkField.inputValue());
    const token = link.hash.slice(1);
    secrets.push(token, link.href);
    o.invitation = { sameOrigin: link.origin === new URL(base).origin, path: link.pathname, hasToken: token.length > 0 };
    await page.screenshot({ path: out + '/' + ids[0] + '-prepared.png', mask: [page.getByTestId('setup-invitation-link')] });
    step('invitation: unused link');
    const invited = await freshPage();
    await invited.goto(link.href);
    o.invitedView = await inviteView(invited);
    await closeContext(invited);
    o.before = { settings: await facts(), attention: await attentionItem(admin.key, workflow.id) };
    step('invitation: signed CLI join');
    fail(env.QA_CLI, 'QA_CLI (the signed release CLI) is not set');
    const home = runtime + '/qa14489-join-home';
    mkdirSync(home, { recursive: true });
    try {
      execFileSync(env.QA_CLI, ['join', '--invite', token, '--engine-url', new URL(base).origin], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
        env: { PATH: env.PATH, HOME: home, SUBKIT_ENGINE_URL: new URL(base).origin, NO_COLOR: '1', NO_UPDATE_CHECK: '1' } });
    } catch (error) {
      throw new Error('the signed CLI join exited ' + (error.status ?? error.code) + ': ' + String(error.stderr ?? '').split('\n')[0]);
    }
    const memberKey = JSON.parse(readFileSync(home + '/.subkit/config.json', 'utf8')).profiles.default.api_key;
    secrets.push(memberKey);
    const who = (await api('/v1/identity/whoami', { key: memberKey, expect: 200 })).data;
    const adminWho = (await api('/v1/identity/whoami', { key: admin.key, expect: 200 })).data;
    o.member = { id: who.id, role: who.role_name, sameTenant: who.tenant_id === adminWho.tenant_id };
    step('invitation: reopen Setup');
    const memberSession = await cockpit(memberKey, 'member');
    o.memberSignedIn = memberSession.principal === who.id;
    await closeContext(memberSession.page);
    await closeContext(page);
    const reopened = (await cockpit(admin.key, 'administrator-reopen')).page;
    await reopened.goto(base + '/cockpit/settings?area=setup');
    await testId(reopened, 'settings-setup-approver-status').waitFor().catch(() => {});
    step('invitation: read-back');
    // Read the same decision again; the routing may take a moment to reach the attention list.
    const deadline = Date.now() + 15000;
    do {
      o.after = { settings: await facts(), attention: await attentionItem(admin.key, workflow.id), delegateView: await attentionItem(memberKey, workflow.id) };
      if (o.after.attention?.waiting_on?.user_id === who.id) break;
      await delay(500);
    } while (Date.now() < deadline);
    await reopened.screenshot({ path: out + '/' + ids[0] + '.png' });
    await closeContext(reopened);
    step('invitation: consumed link');
    const replay = await freshPage();
    const [preview] = await Promise.all([
      replay.waitForResponse(r => new URL(r.url()).pathname === '/v1/identity/invites/preview'),
      replay.goto(link.href),
    ]);
    const previewBody = await preview.json().catch(() => ({}));
    o.reopened = { http: preview.status(), code: previewBody.code ?? null, view: await inviteView(replay) };
    await replay.screenshot({ path: out + '/' + ids[0] + '-consumed.png' });
    await closeContext(replay);
    o.finalWaitingOn = (await attentionItem(admin.key, workflow.id))?.waiting_on?.user_id ?? null;
    save(ids[0] + '.observation.json', o);
    return judgeInvitation(o);
  } finally {
    save(ids[0] + '.observation.json', o);
    await api('/v1/schedules/' + schedule.id, { key: author.key, method: 'PUT', body: { paused: true } }).catch(() => {});
  }
}

// ---- Journey 2: an auditor reopens a filtered event link in another time zone -----------------------------
async function auditJourney() {
  step('audit: auditor and seeded events');
  const role = (await api('/v1/rbac/roles', { key: owner.api_key, method: 'POST', expect: 201, body: { name: 'qa14489-auditor' } })).data;
  await api('/v1/rbac/roles/' + role.id + '/permissions', { key: owner.api_key, method: 'POST', expect: 200, body: { permission: 'audit:read' } });
  const auditor = await account('qa14489-auditor', 'member');
  await api('/v1/rbac/users/' + auditor.id + '/role', { key: owner.api_key, method: 'POST', expect: 200, body: { role_id: role.id } });
  const seedStart = new Date().toISOString();
  const workflow = (await api('/v1/workflows', { key: owner.api_key, method: 'POST', expect: 201, body: {
    name: 'QA14489 audit control', slug: 'qa14489-audit-control', input_schema: { type: 'object' },
    steps: [{ id: 'result', kind: 'transform', language: 'javascript', expression: 'return 1;' }],
  } })).data;
  const day = new Date(Date.now() + 3 * 86400000);
  const schedule = (await api('/v1/schedules', { key: owner.api_key, method: 'POST', expect: [200, 201], body: {
    workflow_id: workflow.id, cron: [day.getUTCMinutes(), day.getUTCHours(), day.getUTCDate(), day.getUTCMonth() + 1, '*'].join(' '),
    timezone: 'UTC', execution_mode: 'dev', paused: true, input: {},
  } })).data;
  const level = (await api('/v1/settings/log.level', { key: owner.api_key, expect: 200 })).data.value;
  // A more verbose level: the Engine-log check needs the request log, so the change never lowers it.
  await api('/v1/settings/log.level', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: level === 'debug' ? 'info' : 'debug' } });
  const events = {};
  for (const [action, resource] of [['workflow.created', workflow.id], ['schedule.created', schedule.id], ['settings.changed', 'log.level']]) {
    const list = (await api('/v1/audit-log?' + new URLSearchParams({ action, ts_from: seedStart }), { key: auditor.key, expect: 200 })).data.items;
    const entry = list.find(item => item.action === action && item.resource_id === resource);
    fail(entry, action + ' is missing from the auditor\'s audit log');
    events[action] = { id: entry.id, ts: entry.ts, action, resource_id: entry.resource_id };
  }
  const control = events['workflow.created'];
  const targets = [events['settings.changed'], events['schedule.created']];
  const entry = events['schedule.created'];
  const seeded = [control, ...targets];
  const minute = 60000;
  const rangeStart = Math.floor(Math.min(...seeded.map(event => Date.parse(event.ts))) / minute) * minute;
  const rangeEnd = (Math.floor(Math.max(...seeded.map(event => Date.parse(event.ts))) / minute) + 1) * minute;
  const range = { from: new Date(rangeStart).toISOString(), to: new Date(rangeEnd).toISOString() };
  const outsideRange = { from: new Date(rangeEnd + 2 * minute).toISOString(), to: new Date(rangeEnd + 4 * minute).toISOString() };
  // The range must lie in the past before the first browser read, so later events cannot enter it.
  if (Date.now() <= rangeEnd + 1000) await delay(rangeEnd + 1000 - Date.now());

  const individual = async () => {
    for (const event of targets) {
      const list = (await api('/v1/audit-log?' + new URLSearchParams({ action: event.action, ts_from: event.ts }), { key: auditor.key })).data?.items ?? [];
      const detail = (await api('/v1/audit-log/' + event.id, { key: auditor.key })).data;
      if (!list.some(row => row.id === event.id && row.ts === event.ts) || detail?.id !== event.id || detail.action !== event.action || detail.resource_id !== event.resource_id) return false;
    }
    return true;
  };
  const auditList = (page, matches = () => true) => page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().method() === 'GET' && url.origin === base && url.pathname === '/v1/audit-log' && matches(url.searchParams);
  });
  const navigate = async (page, address) => {
    const pending = auditList(page);
    await page.goto(address);
    return pending;
  };
  // The filter form lives in a sheet behind the Filters button; the scope sits under More filters.
  const filters = async page => {
    await testId(page, 'audit-workspace').waitFor();
    const form = page.getByTestId('audit-filters').filter({ visible: true });
    if (!(await form.isVisible())) {
      await testId(page, 'audit-filter-open').click();
      await form.waitFor();
    }
    const more = form.getByTestId('audit-filter-more-toggle');
    if (await more.getAttribute('aria-expanded') !== 'true') await more.click();
    return form;
  };
  // A timeline row: the list item that holds the event button and its <time datetime>.
  const eventRows = page => page.locator('li').filter({ has: page.getByTestId('audit-timeline-event') });
  const scopeSelect = form => form.locator('select:has(option[value="decisions"])');
  const apply = async (page, form, matches) => {
    const pending = auditList(page, matches);
    await form.getByTestId('audit-filter-apply').click();
    return pending;
  };
  /** One read: the Cockpit's request and answer, and what the page shows. */
  async function read(page, response, name, zone) {
    const query = new URL(response.url()).searchParams;
    const items = response.status() === 200 ? (await response.json()).items ?? [] : [];
    const form = await filters(page);
    const rows = eventRows(page);
    for (const event of seeded.filter(event => items.some(item => item.id === event.id)))
      await rows.filter({ has: page.locator('time[datetime="' + event.ts + '"]') }).first().waitFor().catch(() => {});
    const visible = await rows.locator('time').evaluateAll(nodes => nodes.map(node => node.dateTime));
    const address = new URL(page.url());
    const selectedEntry = address.searchParams.get('entry');
    address.searchParams.delete('entry');
    const shown = { scope: await scopeSelect(form).inputValue(), fromDisplay: await form.getByTestId('audit-from').inputValue(),
      toDisplay: await form.getByTestId('audit-to').inputValue() };
    await page.screenshot({ path: out + '/' + ids[1] + '-' + name + '.png' });
    await page.keyboard.press('Escape');
    await form.waitFor({ state: 'hidden' }).catch(() => {});
    return {
      zone, http: response.status(), filterAddress: address.pathname + address.search, selectedEntry, ...shown,
      from: query.get('ts_from'), to: query.get('ts_to'), actions: (query.get('action') ?? '').split(',').filter(Boolean),
      eventIds: items.map(item => item.id).sort(),
      watched: Object.fromEntries(seeded.map(event => [event.action, { response: items.some(item => item.id === event.id), visible: visible.includes(event.ts) }])),
    };
  }
  /** The normal link: the Cockpit's own share control when it has one, otherwise the address after Apply. */
  async function normalLink(page) {
    const name = /^(share|copy)( (this|audit|filtered|page))? (link|url)$|^share$/i;
    const workspace = page.getByTestId('resource-audit');
    const control = workspace.getByRole('button', { name }).or(workspace.getByRole('link', { name })).filter({ visible: true });
    if (await control.count() !== 1) return { kind: 'address after Apply', href: page.url() };
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await control.click();
    return { kind: 'share control', href: await page.evaluate(() => navigator.clipboard.readText()) };
  }
  async function round(origin, receiver, number) {
    const tag = 'round-' + number;
    const r = { origin, receiver, control: control.action, targets: targets.map(event => event.action), entry, range, outsideRange };
    step('audit: ' + tag + ' filter in ' + origin);
    r.individual = await individual();
    const first = (await cockpit(auditor.key, 'auditor-' + tag + '-origin', origin)).page;
    await navigate(first, base + '/cockpit/audit');
    let form = await filters(first);
    await form.getByTestId('audit-from').fill(localDisplay(range.from, origin));
    await form.getByTestId('audit-to').fill(localDisplay(range.to, origin));
    r.all = await read(first, await apply(first, form, q => !q.has('action') && q.get('ts_to') === range.to), tag + '-all', origin);
    form = await filters(first);
    await scopeSelect(form).selectOption('decisions');
    r.before = await read(first, await apply(first, form, q => !!q.get('action') && !!q.get('ts_to')), tag + '-decisions', origin);
    r.link = await normalLink(first);
    fail(new URL(r.link.href).origin === base, 'the normal link leaves the Engine');
    step('audit: ' + tag + ' open the event');
    await eventRows(first).filter({ has: first.locator('time[datetime="' + entry.ts + '"]') }).getByTestId('audit-timeline-entry-open').click();
    await first.waitForURL(url => url.searchParams.get('entry') === entry.id);
    const entryLink = first.url();
    await closeContext(first);
    step('audit: ' + tag + ' reopen in ' + origin);
    const same = (await cockpit(auditor.key, 'auditor-' + tag + '-same', origin)).page;
    r.same = await read(same, await navigate(same, r.link.href), tag + '-same-zone', origin);
    await closeContext(same);
    step('audit: ' + tag + ' reopen in ' + receiver);
    const across = (await cockpit(auditor.key, 'auditor-' + tag + '-other', receiver)).page;
    r.across = await read(across, await navigate(across, r.link.href), tag + '-other-zone', receiver);
    const detail = across.waitForResponse(response => new URL(response.url()).pathname === '/v1/audit-log/' + entry.id);
    r.explicit = await read(across, await navigate(across, entryLink), tag + '-event-link', receiver);
    const detailResponse = await detail;
    const body = await detailResponse.json().catch(() => ({}));
    r.detail = { http: detailResponse.status(), id: body.id, action: body.action };
    step('audit: ' + tag + ' later range');
    form = await filters(across);
    await form.getByTestId('audit-from').fill(localDisplay(outsideRange.from, receiver));
    await form.getByTestId('audit-to').fill(localDisplay(outsideRange.to, receiver));
    r.outside = await read(across, await apply(across, form, q => q.get('ts_to') === outsideRange.to), tag + '-later-range', receiver);
    await closeContext(across);
    return r;
  }
  const o = { seedStart, events, rounds: [] };
  try {
    o.rounds.push(await round('UTC', 'Asia/Tokyo', 1));
    o.rounds.push(await round('Asia/Tokyo', 'UTC', 2));
  } finally {
    save(ids[1] + '.observation.json', o);
    await api('/v1/settings/log.level', { key: owner.api_key, method: 'PUT', body: { value: level } }).catch(() => {});
  }
  return judgeAuditLink(o);
}

// ---- Journey 3: an unpublished Unicode subtitle is previewed and abandoned --------------------------------
async function brandingJourney() {
  const path = '/v1/tenant/branding';
  step('branding: second administrator');
  const reader = await account('qa14489-branding-observer', 'admin');
  const saved = async () => {
    const { revision, subtitle } = (await api(path, { key: reader.key, expect: 200 })).data;
    return { revision, subtitle: subtitle ?? null };
  };
  const writer = await issueKey(owner.user_id, 'qa14489 branding editor');
  const o = { draft: unicodeDraft };
  o.baseline = await saved();
  step('branding: draft in the editor');
  const page = (await cockpit(writer, 'branding')).page;
  const writes = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname === path && response.request().method() !== 'GET') writes.push({ method: response.request().method(), status: response.status() });
  });
  await page.goto(base + '/cockpit/settings?area=workspace');
  const field = testId(page, 'branding-subtitle');
  await field.fill(unicodeDraft);
  const preview = testId(page, 'branding-preview');
  await preview.getByText(unicodeDraft).first().waitFor().catch(() => {});
  o.previewText = await preview.innerText();
  await preview.screenshot({ path: out + '/' + ids[2] + '-draft.png' });
  o.during = await saved();
  step('branding: reload the editor');
  await page.reload();
  await field.waitFor();
  await page.waitForLoadState('networkidle').catch(() => {});
  o.reopened = await field.inputValue();
  await page.screenshot({ path: out + '/' + ids[2] + '.png' });
  o.after = await saved();
  o.browserWrites = writes;
  await closeContext(page);
  save(ids[2] + '.observation.json', o);
  return judgeBrandingDiscard(o);
}

const journeys = [invitationJourney, auditJourney, brandingJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14489-owner@example.test', tenant_name: 'Synthetic QA14489 cockpit workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await journeys[index](); }
    catch (error) {
      const pages = (browser?.contexts() ?? []).flatMap(context => context.pages());
      for (const [n, page] of pages.entries()) await page.screenshot({ path: out + '/' + id + '-interrupted-' + n + '.png' }).catch(() => {});
      for (const context of browser?.contexts() ?? []) await context.close().catch(() => {});
      row = { status: 'failed', expected: expected[index], actual: (stage ? stage + ': ' : '') + String(error.message).split('\n')[0] };
    }
    for (const context of browser?.contexts() ?? []) await context.close().catch(() => {});
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + '.png'] });
  }
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'Setup did not complete: ' + String(error.message).split('\n')[0] });
} finally {
  await browser?.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
save('browser-calls.json', { calls: browserCalls, rateLimitedSignIns });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [], attempts, verdict_before_log_check: status });
