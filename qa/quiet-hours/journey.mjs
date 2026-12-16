import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {observeBrowserStartup} from '../lib/browser-readiness.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const setup = '/v1/identity/me/setup';
const attention = '/v1/attention';
const report = {release: process.env.QA_RELEASE_TAG, started_at: new Date().toISOString(), cases: [], http: [], cockpit_setup_write_attempts: 0};
const save = () => writeFileSync('evidence/observations.json', JSON.stringify(report, null, 2) + '\n');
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
  const sessions = [];
  try {
    report.cases.push({id, expected, actual: await run(() => login(sessions)), status: 'passed'});
  } catch (error) {
    report.cases.push({id, expected, diagnostic: String(error).replaceAll(key, '[redacted-key]').replaceAll(base.origin, '[loopback]').split('\n').slice(0, 9).join('\n'), status: 'needs_review'});
    process.exitCode = 1;
  } finally {
    report.cases.at(-1).sessions = sessions;
    save();
  }
}
const boot = await api('POST', '/v1/bootstrap/complete', null, {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'owner@example.test',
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
async function login(sessions) {
  const context = await browser.newContext({locale: 'en-US', timezoneId: 'Europe/Berlin', viewport: {width: 1440, height: 960}});
  try {
    const session = {};
    sessions.push(session);
    return await signIn(await context.newPage(), session);
  } catch (error) {
    await context.close();
    throw error;
  }
}
async function signIn(page, session) {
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
  const startup = observeBrowserStartup(page, base.origin);
  await page.goto(base.href);
  await startup(tab => test(tab, 'auth-provider-api-key').waitFor(), session);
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
  await page.screenshot({animations: 'disabled', path: 'evidence/' + name + '.png', mask: [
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
async function selectedDays(page) {
  const result = [];
  for (let day = 1; day <= 7; day++) {
    if (await notify(page, 'day-' + day).getAttribute('aria-pressed') === 'true') result.push(day);
  }
  return result;
}
const zone = 'Europe/Berlin';
const localDay = () => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(
  new Intl.DateTimeFormat('en-US', {weekday: 'short', timeZone: zone}).format(new Date()),
) + 1;
const priorDay = (day) => day === 1 ? 7 : day - 1;
const days = [1, 2, 3, 4, 5, 6, 7].filter((day) => ![localDay(), priorDay(localDay())].includes(day));
const working = {mode: 'working_hours', from: '22:15', to: '06:30', days: [days[0], days.at(-1)]};
const daily = {mode: 'daily_digest', at: '09:17'};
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
  const matches = rows.filter(item => item.subject?.id === workflow.id && item.reason === 'version_awaiting_approval');
  assert.equal(matches.length, 1);
  const [row] = matches;
  assert.equal(row?.reason, 'version_awaiting_approval');
  assert.ok(row.id);
  const inbox = new URL('/cockpit/intake', base);
  await page.goto(inbox.href);
  assert.equal(new URL(page.url()).origin, inbox.origin);
  assert.equal(new URL(page.url()).pathname, inbox.pathname);
  const list = page.getByTestId('inbox-page').locator('[data-slot="collection"]');
  const searchId = await list.getByRole('searchbox').getAttribute('id');
  assert.ok(searchId);
  const item = list.getByRole('listitem').filter({has: page.getByText(name, {exact: true})});
  await item.waitFor({state: 'visible'});
  assert.equal(await item.getAttribute('id'), searchId + '-attention:' + row.id);
  await shot(page, image);
  return {id: row.id, reason: row.reason, label: await item.innerText()};
}
let workingSaved;
let originalItem;
try {
  await goal('save-cross-midnight-choices-in-cockpit', 'Visible controls save both times, ordered weekdays, personal timezone and an explicitly enabled critical switch.', async login => {
    const page = await login();
    try {
      await open(page);
      await notify(page, 'working_hours').click();
      await notify(page, 'from').fill(working.from);
      await notify(page, 'to').fill(working.to);
      await selectDays(page, working.days);
      await notify(page, 'timezone').click();
      await notify(page, 'timezone-search').fill('Berlin');
      await page.locator('[data-testid="setup-notify-timezone-option"][data-zone="Europe/Berlin"]').click();
      const critical = notify(page, 'critical');
      if (await critical.getAttribute('aria-checked') !== 'true') await critical.click();
      await shot(page, 'working-before-save');
      const status = await apply(page);
      workingSaved = await reads();
      assert.deepEqual(scoped(workingSaved), {notifications: working, timezone: zone, critical_breakthrough: true});
      return {status, setup: scoped(workingSaved)};
    } finally {
      await page.context().close();
    }
  });

  await goal('partial-put-preserves-omitted-fields', 'A schedule-only HTTP update keeps the previous personal timezone, critical choice, and other personal setup fields.', async () => {
    assert.ok(workingSaved, 'Blocked by working-hours save');
    const changed = {...working, to: '06:35'};
    await api('PUT', setup, key, {notifications: changed});
    const after = await reads();
    const {updated_at: updatedAt, ...preferences} = after;
    const {updated_at: previousUpdatedAt, ...previousPreferences} = workingSaved;
    workingSaved = after;
    assert.deepEqual(preferences, {...previousPreferences, notifications: changed});
    assert.ok(Date.parse(updatedAt) >= Date.parse(previousUpdatedAt));
    return {request_fields: ['notifications'], before: scoped({...after, notifications: working}), after: scoped(after), all_other_fields_equal: true};
  });

  await goal('reject-no-days-and-preserve-saved-choice', 'Fresh Cockpit session rehydrates the schedule, rejects an empty day set and reloads the earlier selection.', async login => {
    assert.ok(workingSaved, 'Blocked by working-hours save');
    const current = workingSaved.notifications;
    const page = await login();
    try {
      await open(page);
      assert.equal(await notify(page, 'from').inputValue(), current.from);
      assert.equal(await notify(page, 'to').inputValue(), current.to);
      assert.deepEqual(await selectedDays(page), current.days);
      const zoneText = await notify(page, 'timezone').innerText();
      assert.match(zoneText, /Berlin/);
      assert.equal(await notify(page, 'critical').getAttribute('aria-checked'), 'true');
      await shot(page, 'working-fresh-session');
      const writes = report.cockpit_setup_write_attempts;
      await selectDays(page, []);
      await notify(page, 'apply').click();
      const error = notify(page, 'error');
      await error.waitFor();
      const validation = await error.innerText();
      await shot(page, 'no-days-rejected');
      assert.deepEqual(await reads(), workingSaved);
      assert.equal(report.cockpit_setup_write_attempts - writes, 0);
      await page.reload();
      await test(page, 'settings-setup-change-notify').click();
      assert.deepEqual(await selectedDays(page), current.days);
      return {first_fresh_timezone_label: zoneText, first_fresh_critical_checked: true, validation, cockpit_puts: 0, restored_days: current.days};
    } finally {
      await page.context().close();
    }
  });

  await goal('needs-you-visible-outside-saved-working-hours', 'With critical breakthrough off, a real pending approval remains visible in the Inbox while neither the current nor previous local day is enabled.', async login => {
    assert.ok(workingSaved, 'Blocked by working-hours save');
    const page = await login();
    try {
      await open(page);
      if (await notify(page, 'critical').getAttribute('aria-checked') === 'true') await notify(page, 'critical').click();
      await apply(page);
      const saved = scoped(await reads());
      assert.deepEqual(saved, {notifications: workingSaved.notifications, timezone: zone, critical_breakthrough: false});
      const today = localDay();
      assert.ok(today > 0 && !saved.notifications.days.includes(today) && !saved.notifications.days.includes(priorDay(today)));
      await settings(page, 'notifications');
      const quiet = test(page, 'settings-notification-quiet-active');
      await quiet.waitFor();
      assert.equal(await test(page, 'settings-notification-from').inputValue(), saved.notifications.to);
      assert.equal(await test(page, 'settings-notification-until').inputValue(), saved.notifications.from);
      const quietLabel = await quiet.innerText();
      await shot(page, 'working-notifications-quiet');
      originalItem = await pending(page, 'needs-you-working-quiet-hours');
      return {quietLabel, checked_at: new Date().toISOString(), local_weekday: today, previous_local_weekday: priorDay(today), setup: saved, visible_item: originalItem};
    } finally {
      await page.context().close();
    }
  });

  await goal('change-to-daily-and-reopen-in-two-new-sessions', 'The same operator saves daily delivery and sees the saved choice in both Settings surfaces in two fresh sessions.', async login => {
    const page = await login();
    try {
      await open(page);
      await notify(page, 'daily_digest').click();
      await notify(page, 'at').fill(daily.at);
      await apply(page);
      assert.deepEqual(scoped(await reads()).notifications, daily);
    } finally {
      await page.context().close();
    }
    const reopens = [];
    for (const attempt of [1, 2]) {
      const fresh = await login();
      try {
        await settings(fresh, 'notifications');
        const panel = test(fresh, 'settings-notification-schedule');
        await test(fresh, 'settings-notification-at').waitFor();
        assert.equal(await test(fresh, 'settings-notification-at').inputValue(), daily.at);
        const documentedLinePresent = /From your setup|Open setup/i.test(await panel.innerText());
        await shot(fresh, 'daily-notifications-' + attempt);
        await open(fresh);
        assert.equal(await notify(fresh, 'at').inputValue(), daily.at);
        assert.match(await notify(fresh, 'timezone').innerText(), /Berlin/);
        assert.equal(await notify(fresh, 'critical').getAttribute('aria-checked'), 'false');
        const saved = scoped(await reads());
        assert.deepEqual(saved, {notifications: daily, timezone: zone, critical_breakthrough: false});
        await shot(fresh, 'daily-fresh-session-' + attempt);
        reopens.push({attempt, setup: saved, notifications_at: daily.at, documented_summary_line_present: documentedLinePresent});
        if (attempt === 2) {
          await goal('needs-you-retains-identical-item-under-daily-mode', 'Reopen the Inbox in the second fresh daily session and find the same pending approval.', async () => {
            assert.ok(originalItem, 'Blocked by initial attention proof');
            assert.deepEqual(scoped(await reads()).notifications, daily);
            const item = await pending(fresh, 'needs-you-daily');
            assert.equal(item.id, originalItem.id);
            return item;
          });
        }
      } finally {
        await fresh.context().close();
      }
    }
    return {reopens};
  });
} finally {
  await browser.close();
  await api('PUT', '/v1/schedules/' + schedule.id, key, {paused: true});
  report.finished_at = new Date().toISOString();
  save();
}
