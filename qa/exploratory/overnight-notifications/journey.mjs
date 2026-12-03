import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { PIN } from '../../release-pin.mjs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const output = process.env.QA_FIRST_OUTPUT;
const setup = '/v1/identity/me/setup';
const attention = '/v1/attention';
const report = {release: PIN.tag, started_at: new Date().toISOString(), cases: [], http: [], cockpit_setup_write_attempts: 0};
const save = () => writeFileSync(output + '/observations.json', JSON.stringify(report, null, 2) + '\n');
async function api(method, path, key, body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method, headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  report.http.push({surface: 'independent-http', method, path: path.replace(/\?.*/, ''), status: response.status});
  assert.equal(response.status, expected, method + ' ' + path);
  return response.json();
}
async function goal(id, expected, run) {
  console.log(id);
  try {
    report.cases.push({id, expected, actual: await run(), status: 'passed'});
  } catch (error) {
    report.cases.push({id, expected, diagnostic: String(error).replaceAll(key, '[redacted-key]').replaceAll(base.origin, '[loopback]').split('\n').slice(0, 9).join('\n'), status: 'needs_review'});
    process.exitCode = 1;
  } finally {
    save();
  }
}
const boot = await api('POST', '/v1/bootstrap/complete', null, {
  token: process.env.QA_FIRST_BOOTSTRAP, admin_email: 'owner@example.test',
  tenant_name: 'Synthetic Quiet Hours QA', llm_provider: 'mock', llm_api_key: 'mock',
});
const fixture = await api('POST', '/v1/identity/users', boot.api_key, {
  email: 'operator@example.test', display_name: 'Synthetic Operator', role: 'member', invite: {},
}, 201);
const {api_key: key} = await api('POST', '/v1/identity/invites/redeem', null, {token: fixture.invite.plaintext_token});
const me = await api('GET', '/v1/identity/whoami', key);
assert.equal(me.id, fixture.id);
assert.equal(me.role_name, 'member');

const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible: true}).first();
const notify = (page, id) => test(page, 'setup-notify-' + id);
const reads = () => api('GET', setup, key);
const settings = (page, area) => page.goto(new URL('/cockpit/settings?area=' + area, base).href);
const scoped = (state) => ({
  notifications: state.notifications, timezone: state.timezone, critical_breakthrough: state.critical_breakthrough,
});
async function open(page) {
  await settings(page, 'setup');
  await test(page, 'settings-setup-change-notify').click();
}
async function login() {
  const context = await browser.newContext({locale: 'en-US', timezoneId: 'Europe/Berlin', viewport: {width: 1440, height: 960}});
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url() === new URL(setup, base).href) report.cockpit_setup_write_attempts++;
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === base.origin && [setup, attention].includes(url.pathname)) {
      report.http.push({surface: 'cockpit', method: response.request().method(), path: url.pathname, status: response.status()});
    }
  });
  await page.goto(base.href);
  await test(page, 'auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav = test(page, 'nav-settings');
  const skip = test(page, 'setup-skip');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal(await page.evaluate(async () => (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id), me.id);
  return page;
}
async function shot(page, name) {
  await page.screenshot({animations: 'disabled', path: output + '/' + name + '.png', mask: [
    page.locator('input[name=api_key], [data-sensitive=true]'),
    page.getByText(/@example\.test|wf_live_/).filter({visible: true}),
  ]});
}
async function apply(page) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === setup && r.request().method() === 'PUT'),
    notify(page, 'apply').click(),
  ]);
  assert.equal(response.status(), 200);
  return response.status();
}
async function selectDays(page, days) {
  for (let day = 1; day <= 7; day++) {
    const control = notify(page, 'day-' + day);
    if ((await control.getAttribute('aria-pressed') === 'true') !== days.includes(day)) await control.click();
  }
}
const zone = 'Asia/Katmandu';
const stamp = date => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: zone,
    weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(date)
    .map(part => [part.type, part.value]));
  return { time: parts.hour + ':' + parts.minute,
    day: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(parts.weekday) + 1, utc: date.toISOString() };
};
const name = 'Cedar review checkpoint';
const workflow = await api('POST', '/v1/workflows', key, {
  name, slug: 'cedar-review-checkpoint',
  steps: [{kind: 'transform', id: 'result', language: 'javascript', expression: 'return 17;'}],
}, 201);
const schedule = await api('POST', '/v1/schedules', key, {
  workflow_id: workflow.id, cron: '0 8 1 1 *', timezone: 'UTC', execution_mode: 'dev', input: {},
}, 201);
async function pending(page, image) {
  const rows = (await api('GET', attention, key)).items;
  const row = rows.find((item) => item.subject?.id === workflow.id);
  assert.equal(row?.reason, 'version_awaiting_approval');
  await page.goto(new URL('/cockpit', base).href);
  await page.getByText('Needs you', {exact: true}).filter({visible: true}).first().waitFor();
  const item = test(page, 'attention-list').getByText(name, {exact: false}).filter({visible: true}).first();
  await item.waitFor();
  await shot(page, image);
  return {id: row.id, reason: row.reason, label: await item.innerText()};
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  await goal('review-pending-work-across-actual-overnight-end', 'Only the previous local weekday is selected. Its working window continues across midnight until Until; after that instant the quiet indicator appears and the member can still open the same pending approval.', async () => {
    const page = await login();
    await open(page);
    const now = Date.now();
    const cutoff = Math.ceil((now + 70000) / 60000) * 60000;
    const start = stamp(new Date(now));
    const end = stamp(new Date(cutoff));
    assert.ok(start.time < '09:00' && end.day === start.day, 'fixture requires early morning in Kathmandu');
    const previous = start.day === 1 ? 7 : start.day - 1;
    const working = {mode: 'working_hours', from: '22:00', to: end.time, days: [previous]};
    report.boundary = { browserZone: 'Europe/Berlin', personalZone: zone, start, end, working };
    await notify(page, 'working_hours').click();
    await notify(page, 'from').fill(working.from);
    await notify(page, 'to').fill(working.to);
    await selectDays(page, working.days);
    await notify(page, 'timezone').click();
    await notify(page, 'timezone-search').fill('mandu');
    await page.locator('[data-testid="setup-notify-timezone-option"][data-zone="Asia/Katmandu"]').click();
    const critical = notify(page, 'critical');
    if (await critical.getAttribute('aria-checked') === 'true') await critical.click();
    await apply(page);
    report.saved = scoped(await reads());
    assert.deepEqual(report.saved, {notifications: working, timezone: zone, critical_breakthrough: false});
    await settings(page, 'notifications');
    const quiet = test(page, 'settings-notification-quiet-active');
    await test(page, 'settings-notification-from').waitFor();
    report.before = { at: stamp(new Date()), quiet: await quiet.isVisible(),
      quietFrom: await test(page, 'settings-notification-from').inputValue(),
      quietUntil: await test(page, 'settings-notification-until').inputValue() };
    assert.ok(Date.parse(report.before.at.utc) < cutoff);
    assert.equal(report.before.quiet, false);
    assert.equal(report.before.quietFrom, working.to);
    assert.equal(report.before.quietUntil, working.from);
    await shot(page, 'before-not-quiet');
    report.before.item = await pending(page, 'before-needs-you');
    save();
    while (Date.now() < cutoff + 1000) await wait(Math.min(5000, cutoff + 1000 - Date.now()));
    await settings(page, 'notifications');
    await quiet.waitFor();
    report.after = { at: stamp(new Date()), quiet: await quiet.isVisible(), quietLabel: await quiet.innerText(),
      saved: scoped(await reads()) };
    assert.equal(report.after.at.day, start.day);
    assert.deepEqual(report.after.saved, report.saved);
    await shot(page, 'after-quiet-indicator');
    report.after.item = await pending(page, 'after-needs-you');
    assert.equal(report.after.item.id, report.before.item.id);
    const row = test(page, 'attention-list').locator('li').filter({hasText: name}).first();
    await row.locator('[data-testid$="-primary"]').click();
    const review = page.getByTestId('authority-grant-dialog');
    await review.waitFor();
    report.after.reviewOpened = true;
    await shot(page, 'review-during-quiet-hours');
    await page.keyboard.press('Escape');
    await review.waitFor({state: 'hidden'});
    report.after.pendingAfterCancel = (await api('GET', attention, key)).items
      .some(item => item.id === report.before.item.id && item.reason === 'version_awaiting_approval');
    assert.equal(report.after.pendingAfterCancel, true);
    const link = test(page, 'attention-list').getByRole('link').filter({hasText: name}).first();
    const target = new URL(await link.getAttribute('href'), base);
    assert.ok(target.pathname.includes(workflow.id));
    await link.click();
    await page.waitForURL(url => url.pathname === target.pathname);
    report.after.opened = new URL(page.url()).pathname;
    await shot(page, 'opened-approval');
    await page.context().close();
    return {item: report.after.item, workflow: workflow.id, before: report.before, after: report.after};
  });
} finally {
  await browser.close();
  await api('PUT', '/v1/schedules/' + schedule.id, key, {paused: true});
  report.finished_at = new Date().toISOString();
  save();
}
