import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const { QA_BASE, QA_RUNTIME, QA_CHROMIUM_EXECUTABLE } = process.env;
const base = new URL(QA_BASE);
assert.equal(base.hostname, '127.0.0.1', 'Use a disposable loopback engine');
const directory = QA_RUNTIME + '/evidence';
const fixture = JSON.parse(readFileSync(QA_RUNTIME + '/audit-fixture.json', 'utf8'));
const targets = ['settings.changed', 'schedule.created'].map(action => fixture.events[action]);
const control = fixture.events['workflow.created'];
const timezones = ['UTC', 'Asia/Tokyo'];
const records = [];
const comparisons = [];
const browser = await chromium.launch({ executablePath: QA_CHROMIUM_EXECUTABLE });
const auditPath = '/cockpit/audit';

function formatted(time, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23', timeZone,
  }).format(new Date(time));
}

async function signIn(timezoneId) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId, viewport: { width: 1680, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(new URL('/cockpit/', base).href);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(fixture.auditorKey);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  return page;
}

function waitForAuditList(page, matches = () => true) {
  return page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().method() === 'GET' &&
      url.origin === base.origin && url.pathname === '/v1/audit-log' &&
      matches(url.searchParams);
  });
}

async function navigate(page, address) {
  const pending = waitForAuditList(page);
  const navigation = await page.goto(address);
  assert.equal(navigation.status(), 200);
  return pending;
}

async function openMoreFilters(page) {
  await page.getByTestId('audit-workspace').waitFor();
  const filters = page.getByTestId('audit-filters').filter({ visible: true });
  const button = filters.getByTestId('audit-filter-more-toggle');
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
  return filters;
}

async function apply(page, filters, predicate) {
  const pending = waitForAuditList(page, predicate);
  await filters.getByTestId('audit-filter-apply').click();
  return pending;
}

async function collect(page, response, name, zone) {
  const query = new URL(response.url()).searchParams;
  const browserUrl = new URL(page.url());
  const status = response.status();
  assert.equal(status, 200);
  const { items } = await response.json();
  const filters = await openMoreFilters(page);
  const rows = page.getByTestId('audit-timeline-event');
  const sourceEventTimes = [control, ...targets].map(event => event.ts);
  const expectedPresent = items.filter(item => sourceEventTimes.includes(item.ts));
  for (const event of expectedPresent) {
    await rows.filter({ has: page.locator(`time[datetime="${event.ts}"]`) }).first().waitFor();
  }
  const visibleTimes = await rows.locator('time').evaluateAll(nodes => nodes.map(node => node.dateTime));
  const urlActions = (browserUrl.searchParams.get('action') || '').split(',').filter(Boolean);
  const requestActions = (query.get('action') || '').split(',').filter(Boolean);
  const watched = [control, ...targets];
  const address = browserUrl.pathname + browserUrl.search;
  const selectedEntry = browserUrl.searchParams.get('entry');
  browserUrl.searchParams.delete('entry');
  const snapshot = {
    name, zone, status,
    address,
    filter_address: browserUrl.pathname + browserUrl.search,
    selected_entry: selectedEntry,
    scope: await filters.locator('select:has(option[value="decisions"])').inputValue(),
    from_display: await filters.getByTestId('audit-from').inputValue(),
    to_display: await filters.getByTestId('audit-to').inputValue(),
    url_action_count: urlActions.length,
    api_action_count: requestActions.length,
    api_actions: requestActions,
    from: query.get('ts_from'), to: query.get('ts_to'),
    event_count: items.length,
    event_ids: items.map(item => item.id).sort(),
    watched_events: Object.fromEntries(watched.map(event => [
      event.action, { response: items.some(item => item.id === event.id), visible: visibleTimes.includes(event.ts) },
    ])),
    screenshot: name + '.png',
  };
  await page.screenshot({ path: directory + '/' + snapshot.screenshot });
  records.push(snapshot);
  return snapshot;
}

function has(snapshot, action) {
  const result = snapshot.watched_events[action];
  return result.response && result.visible;
}

function sameTargets(snapshot) {
  return targets.every(({ action }) => has(snapshot, action));
}

async function normalAddress(page, mode) {
  const workspace = page.getByTestId('resource-audit');
  const name = /^(share|copy)( (this|audit|filtered|page))? (link|url)$|^share$/i;
  const control = workspace.getByRole('button', { name })
    .or(workspace.getByRole('link', { name })).filter({ visible: true });
  if (await control.count() === 0) {
    mode.kind = 'browser address after Apply';
    return page.url();
  }
  assert.equal(await control.count(), 1, 'Expected one visible share control');
  mode.kind = 'Cockpit share control';
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin });
  await control.click();
  return page.evaluate(() => navigator.clipboard.readText());
}

async function verifyIndividualEvents() {
  const headers = { Authorization: 'Bearer ' + fixture.auditorKey };
  for (const event of targets) {
    const query = new URLSearchParams({ action: event.action, ts_from: event.ts });
    const list = await fetch(new URL('/v1/audit-log?' + query, base), { headers });
    assert.equal(list.status, 200);
    const { items } = await list.json();
    assert.ok(items.some(row => row.id === event.id && row.ts === event.ts));
    const detail = await fetch(new URL('/v1/audit-log/' + event.id, base), { headers });
    assert.equal(detail.status, 200);
    const row = await detail.json();
    assert.equal(row.id, event.id);
    assert.equal(row.action, event.action);
    assert.equal(row.resource_id, event.resource_id);
  }
  return true;
}

function assess(name, checks) {
  comparisons.push({ name, ...checks, passed: Object.values(checks).every(Boolean) });
}

async function runRound(origin, receiver, number) {
  const suffix = 'round-' + number;
  const individualReads = await verifyIndividualEvents();
  const page = await signIn(origin);
  await navigate(page, new URL(auditPath, base).href);
  const filters = await openMoreFilters(page);
  const rangeStart = Math.floor(Math.min(...[control, ...targets].map(event => Date.parse(event.ts))) / 60000) * 60000;
  const rangeEnd = (Math.floor(Math.max(...targets.map(event => Date.parse(event.ts))) / 60000) + 1) * 60000;
  const from = new Date(rangeStart).toISOString();
  const to = new Date(rangeEnd).toISOString();
  await filters.getByTestId('audit-from').fill(formatted(from, origin));
  await filters.getByTestId('audit-to').fill(formatted(to, origin));
  const allRead = await apply(page, filters, query => !query.has('action') && query.get('ts_to') === to);
  const all = await collect(page, allRead, suffix + '-all-control', origin);
  await filters.locator('select:has(option[value="decisions"])').selectOption('decisions');
  const applied = await apply(page, filters, query => !!query.get('action') && !!query.get('ts_to'));
  const before = await collect(page, applied, suffix + '-decisions-before', origin);
  const normalLink = {};
  const address = await normalAddress(page, normalLink);
  assert.equal(new URL(address).origin, base.origin, 'Share address must stay on the disposable engine');
  const schedule = fixture.events['schedule.created'];
  await page.getByTestId('audit-timeline-entry-open').filter({
    has: page.locator(`time[datetime="${schedule.ts}"]`),
  }).click();
  await page.waitForURL(url => url.searchParams.get('entry') === schedule.id);
  const entryAddress = page.url();
  await page.context().close();

  const sameZone = await signIn(origin);
  const sameRead = await navigate(sameZone, address);
  const same = await collect(sameZone, sameRead, suffix + '-same-zone-reopen', origin);
  await sameZone.context().close();

  const acrossZone = await signIn(receiver);
  const acrossRead = await navigate(acrossZone, address);
  const across = await collect(acrossZone, acrossRead, suffix + '-other-zone-reopen', receiver);
  const explicitDetail = acrossZone.waitForResponse(response =>
    new URL(response.url()).pathname === '/v1/audit-log/' + schedule.id);
  const explicitRead = await navigate(acrossZone, entryAddress);
  const explicit = await collect(acrossZone, explicitRead, suffix + '-explicit-event-reopen', receiver);
  const detailResponse = await explicitDetail;
  assert.equal(detailResponse.status(), 200);
  const detail = await detailResponse.json();
  const rangeForm = await openMoreFilters(acrossZone);
  const outsideFrom = new Date(rangeEnd + 120000).toISOString();
  const outsideTo = new Date(rangeEnd + 240000).toISOString();
  await rangeForm.getByTestId('audit-from').fill(formatted(outsideFrom, receiver));
  await rangeForm.getByTestId('audit-to').fill(formatted(outsideTo, receiver));
  const outsideRead = await apply(acrossZone, rangeForm, query => query.get('ts_to') === outsideTo);
  const outside = await collect(acrossZone, outsideRead, suffix + '-date-exclusion-control', receiver);
  await acrossZone.context().close();

  assess(suffix + ' ' + normalLink.kind, {
    individual_api_list_and_detail: individualReads,
    all_control_contains_three_seeded_events: [control, ...targets].every(({ action }) => has(all, action)),
    decisions_contains_both_events_before_and_after: [before, same, across].every(sameTargets),
    decisions_excludes_workflow_control: [before, same, across].every(result =>
      !result.watched_events[control.action].response && !result.watched_events[control.action].visible),
    same_decision_events: [same, across, explicit].every(result =>
      JSON.stringify(result.event_ids) === JSON.stringify(before.event_ids)),
    same_scope_stays_selected: [before, same, across].every(result => result.scope === 'decisions'),
    unchanged_action_list: [same, across].every(result =>
      JSON.stringify(result.api_actions) === JSON.stringify(before.api_actions)),
    normal_address_preserves_filters: [same, across, explicit].every(result => result.filter_address === before.filter_address),
    explicit_event_reopens: explicit.selected_entry === schedule.id && detail.id === schedule.id &&
      detail.action === schedule.action && sameTargets(explicit),
    same_utc_bounds: [before, same, across].every(result => result.from === from && result.to === to),
    correct_local_controls: [before, same, across].every(result =>
      result.from_display === formatted(from, result.zone) && result.to_display === formatted(to, result.zone)),
    date_exclusion_control: outside.from === outsideFrom && outside.to === outsideTo &&
      targets.every(({ action }) => !outside.watched_events[action].response && !outside.watched_events[action].visible),
  });
}

try {
  await runRound(timezones[0], timezones[1], 1);
  await runRound(timezones[1], timezones[0], 2);
} catch (error) {
  comparisons.push({
    name: 'browser harness completed',
    passed: false,
    error: String(error.message).split('\n')[0].replaceAll(fixture.auditorKey, '[REDACTED]'),
    location: String(error.stack).match(/audit-persistence\.mjs:\d+:\d+/)?.[0],
  });
} finally {
  await browser.close();
  writeFileSync(directory + '/audit-persistence.json',
    JSON.stringify({ records, comparisons }, null, 2) + '\n');
}
if (comparisons.some(result => !result.passed)) process.exitCode = 1;
