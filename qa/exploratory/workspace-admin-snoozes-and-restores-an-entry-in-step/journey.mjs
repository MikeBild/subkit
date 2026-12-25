// QA-12 AC-5 (features/QA-12-1331-attention-overview/spec.md, design.md next to it): a workspace
// administrator hides an entry under “Needs you” and brings it back, over the HTTP API and with the
// Cockpit's own Snooze and Show again actions; after every step the overview badge, the number of
// entries under “Needs you” and MCP `get_attention` agree. A 31-day snooze is refused and changes
// nothing; the audit log (second administrator's key) records each snooze and each end.
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected result, fixed before the run: apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md#L81-L97
// at the pinned commit, and the release note release-notes.generated.ts#L2613. Cockpit test ids from
// apps/cockpit/src/app/shell.tsx (nav-overview-count) and features/overview/ui/attention-snooze.tsx.
// The verdict is the pure decide() of decide.mjs.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';
import { createConnector, engineClient, openAttentionSurface, openOverviewNavigation, overviewPage, renderedOverviewCount, rowByName, runApprovedRequest, settledReading,
  workspaceAdmin } from '../../lib/attention-journey.mjs';
import { EXPECTATION, FLIPPED, decide } from './decide.mjs';

const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
if (!env.QA_VENDOR) throw new Error('QA_VENDOR is required');
export const ID = 'workspace-admin-snoozes-and-restores-an-entry-in-step';
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const SRC = `https://github.com/MikeBild/subkit/blob/${PIN}/`;
const report = { started: now(), surface: 'Cockpit (Chromium), HTTP and MCP', journey: ID,
  persona: 'Workspace administrator', http: [], mcp: [], cockpit_actions: [], attempts: [] };
const row = {
  id: ID, status: 'inconclusive', persona: 'Workspace administrator',
  goal: 'The administrator hides an entry under Needs you and restores it, and the badge, the list and get_attention always agree.',
  action: 'Two connectors whose endpoint is gone (410) put two entries under Needs you. Snooze A over POST /v1/attention/snooze, Show again in the Cockpit, Snooze B with the Cockpit action, POST /v1/attention/unsnooze for B, then a 31-day snooze of A; after each step read the overview badge, the Needs you list, the Snoozed section and MCP get_attention; read the audit log with a second administrator’s key.',
  expected_urls: [`${SRC}apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md#L81-L97`, `${SRC}apps/cockpit/src/app/release-notes.generated.ts#L2613`],
  contract: 'features/QA-12-1331-attention-overview/spec.md AC-5',
  expected: 'The entry moves to the collapsed Snoozed section. To bring it back early, open Snoozed and select Show again. POST /v1/attention/snooze hides an entry for at most 30 days; GET /v1/attention lists snoozed entries under snoozed. The audit log records “Entry snoozed” and “Snooze ended”. (Badge, Needs you and get_attention agree after every step.)',
  checks: [],
};
report.attempts.push(row);

class Deviation extends Error {}
function check(id, expected, actual, holds = JSON.stringify(expected) === JSON.stringify(actual)) {
  row.checks.push({ id, expected, actual, holds });
  if (!holds) { row.deviation = { row: id, expected, actual }; throw new Deviation(id); }
}

const { http } = engineClient(base, report);
const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

async function snoozedNames(page) {
  const toggle = page.locator('[data-testid="attention-snoozed"] [aria-expanded="false"]').first();
  if (await toggle.count()) await toggle.click();
  return page.evaluate(() => [...document.querySelectorAll('[data-testid]')]
    .filter(e => /^attention-snoozed-\d+$/.test(e.getAttribute('data-testid')))
    .map(e => e.querySelector('span')?.textContent?.trim() ?? null));
}

try {
  const admin = await workspaceAdmin({ http, browser, base, report, label: 'QA-12 administrator', check });
  const ctx = { http, key: admin.key, admin, check };
  const names = { a: 'QA-12 snooze A', b: 'QA-12 snooze B' };
  const ids = {};
  report.runs = [];
  for (const which of ['a', 'b']) {
    ids[which] = await createConnector(ctx, { name: names[which], slug: `qa12-snooze-${which}`, baseUrl: env.QA_VENDOR });
    report.runs.push(await runApprovedRequest(ctx, { connectorId: ids[which], path: '/gone', slug: `qa12-snooze-${which}-read` }));
  }
  const mcp = new Client(base, 'Workspace administrator', admin.key, report.mcp, () => randomBytes(16).toString('hex'));
  await mcp.initialize();
  await mcp.refresh();
  const attention = async () => {
    const value = await mcp.call('get_attention', {}, { includeProtocolStatus: true });
    check('F-11 MCP get_attention answers', false, value.protocol_error);
    return value.data ?? value;
  };

  const { context, page } = await overviewPage({ browser, base, admin });
  // Keep the first failed render observable even if later requests succeed.
  let reloadStep = 'initial';
  report.reloads = [];
  report.browser_failures = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== base || response.status() < 400) return;
    const type = response.request().resourceType();
    report.browser_failures.push({ step: reloadStep, type, status: response.status(),
      retry_after: response.headers()['retry-after'] ?? null });
  });
  const mount = admin.cockpit.match(/^\/cockpit\/i\/[^/]+/)?.[0] ?? '/cockpit';
  function routePlacement() {
    const url = new URL(page.url());
    return {
      same_origin: url.origin === base,
      within_mount: url.pathname === mount || url.pathname.startsWith(mount + '/'),
      inbox_route: url.pathname === '/intake' || url.pathname === mount + '/intake',
    };
  }
  async function reload(step) {
    reloadStep = step;
    const before = routePlacement();
    const response = await page.reload();
    report.reloads.push({ step, before, after: routePlacement(), status: response?.status() ?? null,
      retry_after: response?.headers()['retry-after'] ?? null });
  }
  await page.goto(base + admin.cockpit);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) await skip.click();
  const { surface, readRows, isLoaded } = await openAttentionSurface(page);
  report.attention_surface = surface;
  const inbox = surface === 'inbox';
  if (inbox) {
    row.goal = 'Snooze and restore two connector incidents across the Inbox, API and MCP.';
    row.action = 'Snooze and restore A through the API. Select B in the Inbox, show it again tomorrow and restore it through the API. Read all channels and correlate the four audit events.';
    row.expected = 'Connector incidents disappear from the Inbox until restored and appear under snoozed in MCP. The intake counter counts every active Inbox row (#1703). The Inbox schedules B for tomorrow at 08:00 local time. A refused 31-day snooze preserves all entries.';
    row.expected_urls = ['https://github.com/MikeBild/subkit/blob/v14.11.1/apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md#L64-L77'];
  }

  // One reading of all three channels, taken once the step has settled in the Cockpit
  // (settledReading of qa/lib/attention-journey.mjs), or after 10 s regardless.
  async function reading(step, placed) {
    let previous = null;
    let current = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      const loaded = await isLoaded();
      const rows = await readRows();
      const restore = await openOverviewNavigation(page, surface);
      const badge = await page.evaluate(renderedOverviewCount, { surface });
      await restore();
      const data = await attention();
      current = { loaded, state: { badge, list: rows.map(r => r.name),
        snoozed_section: await snoozedNames(page),
        mcp: { items: (data.items ?? []).map(item => item.subject?.name ?? item.id), snoozed: (data.snoozed ?? []).map(item => item.subject?.name ?? item.id) } } };
      if (settledReading(previous, current, placed)) break;
      previous = current;
      await pause(500);
    }
    report.readings = [...(report.readings ?? []), { step, loaded: current.loaded, state: current.state }];
    await page.screenshot({ path: `${env.QA_RESULTS}/AC-5-${step}.jpg`, type: 'jpeg', quality: 70 });
    return current.state;
  }
  const listed = name => state => state.list.includes(name) && !state.snoozed_section.includes(name) && state.mcp.items.includes(name);
  const hidden = name => state => !state.list.includes(name) && (inbox || state.snoozed_section.includes(name)) && state.mcp.snoozed.includes(name);
  const snoozeKey = async which => {
    const body = (await http('/v1/attention', { key: admin.key })).result;
    const item = (body?.items ?? []).find(entry => entry.id === `connector:${ids[which]}`);
    return item ? `${item.id}|${item.class}|${item.reason}` : null;
  };

  async function recordCockpitAction(action, response) {
    const request = response.request();
    const trace_id = await response.headerValue('x-trace-id');
    const path = new URL(response.url()).pathname;
    report.cockpit_actions.push({ at: now(), action, path, method: request.method(), status: response.status(), trace_id });
    actions.push({ attention_key: request.postDataJSON()?.attention_key, trace_id });
  }

  const steps = {};
  const actions = [];
  steps.before = await reading('before', state => listed(names.a)(state) && listed(names.b)(state));
  const keyA = await snoozeKey('a');
  check('F-12 entry A listed in GET /v1/attention', true, Boolean(keyA));
  const snoozed = await http('/v1/attention/snooze', { method: 'POST', key: admin.key,
    body: { attention_key: keyA, until: new Date(Date.now() + 3 * 3600_000).toISOString() } });
  check('F-13 POST /v1/attention/snooze', 200, snoozed.status);
  actions.push({ attention_key: keyA, trace_id: snoozed.response.headers.get('x-trace-id') });
  await reload('api_snooze');
  steps.api_snooze = await reading('api_snooze', hidden(names.a));

  if (inbox) {
    const response = await http('/v1/attention/unsnooze', { method: 'POST', key: admin.key, body: { attention_key: keyA } });
    check('F-14 restore A through the documented API', 200, response.status);
    actions.push({ attention_key: keyA, trace_id: response.response.headers.get('x-trace-id') });
    await reload('api_restore_a');
    steps.api_restore_a = await reading('api_restore_a', listed(names.a));
  } else {
    const restoreIndex = (await snoozedNames(page)).indexOf(names.a);
    check('F-14 A in the Snoozed section to restore', true, restoreIndex >= 0);
    const restored = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/attention/unsnooze');
    await page.getByTestId(`attention-snoozed-${restoreIndex}-restore`).click();
    await recordCockpitAction('show again', await restored);
    steps.cockpit_restore = await reading('cockpit_restore', listed(names.a));
  }

  const rowB = rowByName(await readRows(), names.b);
  check('F-15 B listed in the Cockpit to snooze', true, Boolean(rowB));
  if (inbox) await page.locator('li').filter({ has: page.getByText(names.b, { exact: true }) }).getByRole('checkbox').click();
  else await page.getByTestId(`${rowB.testid}-snooze`).click();
  const nextMorning = () => page.evaluate(() => {
    const day = new Date();
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 8).toISOString();
  });
  const expectedMorning = inbox ? await nextMorning() : null;
  const snoozedInCockpit = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/attention/snooze');
  if (inbox) await page.getByRole('button', { name: 'Show again tomorrow', exact: true }).click();
  else await page.getByTestId(`${rowB.testid}-snooze-three_hours`).click();
  const response = await snoozedInCockpit;
  check('F-15 B snoozed successfully', 200, response.status());
  await recordCockpitAction(inbox ? 'show again tomorrow' : 'snooze for 3 hours', response);
  if (inbox) {
    const until = response.request().postDataJSON().until;
    const mornings = [expectedMorning, await nextMorning()];
    check('F-15 deadline is tomorrow at 08:00 browser local time', mornings, until, mornings.includes(until));
    await page.getByText('1 moved to tomorrow', { exact: true }).first().waitFor({ state: 'visible' });
  }
  steps.cockpit_snooze = await reading('cockpit_snooze', hidden(names.b));

  const keyB = (await http('/v1/attention', { key: admin.key })).result?.snoozed?.find(entry => entry.attention_key?.startsWith(`connector:${ids.b}|`))?.attention_key;
  check('F-16 B listed under snoozed in GET /v1/attention', true, Boolean(keyB));
  const unsnoozed = await http('/v1/attention/unsnooze', { method: 'POST', key: admin.key, body: { attention_key: keyB } });
  check('F-17 POST /v1/attention/unsnooze', 200, unsnoozed.status);
  await reload('api_unsnooze');
  actions.push({ attention_key: keyB, trace_id: unsnoozed.response.headers.get('x-trace-id') });
  steps.api_unsnooze = await reading('api_unsnooze', listed(names.b));

  const tooLong = await http('/v1/attention/snooze', { method: 'POST', key: admin.key,
    body: { attention_key: await snoozeKey('a'), until: new Date(Date.now() + 31 * 86400_000).toISOString() } });
  await reload('too_long');
  steps.too_long = await reading('too_long', listed(names.a));
  await context.close();

  const audit = await http('/v1/audit-log?resource_type=attention&limit=100', { key: admin.readerKey });
  check('F-18 GET /v1/audit-log with the reader key', 200, audit.status);
  const observed = { surface, names, steps, keys: { a: keyA, b: keyB }, actions,
    too_long: { status: tooLong.status, code: tooLong.result?.code, message: tooLong.result?.message },
    audit: (audit.result?.items ?? []).map(({ action, result, trace_id }) => ({ action, result, trace_id })) };
  report.observed = observed;
  row.outcome_readback = Object.entries(steps).map(([step, s]) => `${step}: badge ${s.badge}, list ${s.list.length}, mcp ${s.mcp.items.length}/${s.mcp.snoozed.length} snoozed`).join('; ');
  const verdict = decide(observed, expectation);
  row.checks.push(...verdict.checks);
  row.deviation = verdict.deviation;
  row.status = verdict.status;
} catch (error) {
  if (error instanceof Deviation) row.status = 'inconclusive';
  else { row.status = 'inconclusive'; row.error = String(error.message).split('\n').slice(0, 6).join('\n').slice(0, 600); }
} finally {
  report.finished = now();
  report.verdict_before_log_check = row.status;
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
