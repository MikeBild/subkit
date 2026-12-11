// QA-12 AC-4 (features/QA-12-1331-attention-overview/spec.md, design.md next to it): with the
// Cockpit overview open, a burst of at least 20 live events within 1 s causes one refresh of the
// overview after the burst went quiet, a continuous 5 s stream at most one refresh per 2 s, and the
// badge never goes back to an older value; afterwards badge and list equal a reader readback.
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected result, fixed before the run: release note release-notes.generated.ts#L2611 at the pinned
// commit (“refreshes the overview once per burst instead of several times a second”), numbers from
// apps/cockpit/src/app/invalidation-batcher.ts#L4-L5. Live events: `connector.*` events refresh
// ["attention"] (apps/cockpit/src/app/live-invalidation.ts). Independent channels: the Cockpit's own
// network stream at /v1/cockpit/events/stream (the burst was real), the Engine access log (count of the
// session's /v1/attention requests) and a readback with a second administrator's key.
import { readFileSync, writeFileSync } from 'node:fs';
import { createConnector, engineClient, openAttentionSurface, openOverviewNavigation, overviewPage, renderedOverviewCount, engineLogLines, runApprovedRequest,
  workspaceAdmin } from '../../lib/attention-journey.mjs';
import { EXPECTATION, FLIPPED, liveDecision } from './decide.mjs';
import { attentionRequests, watchOverviewNetwork } from './timeline.mjs';

const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
if (!env.QA_VENDOR || !env.QA_ENGINE_LOG) throw new Error('QA_VENDOR and QA_ENGINE_LOG are required');
export const ID = 'workspace-admin-sees-one-overview-refresh-per-event-burst';
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const SRC = `https://github.com/MikeBild/subkit/blob/${PIN}/`;
const report = { started: now(), surface: 'Cockpit (Chromium), live event stream and HTTP', journey: ID,
  persona: 'Workspace administrator', http: [], attempts: [] };
const row = {
  id: ID, status: 'inconclusive', persona: 'Workspace administrator',
  goal: 'The overview stays calm during bursts of live events: one refresh per burst, no flicker, no older state.',
  action: 'With the overview open, the administrator restores a snoozed entry while changing 24 connectors, then changes one connector every 200 ms for over five seconds. Chromium records delivered frames, attention requests and badge samples. A second administrator reads the final attention list.',
  expected_urls: [`${SRC}apps/cockpit/src/app/release-notes.generated.ts#L2611`, `${SRC}apps/cockpit/src/app/invalidation-batcher.ts#L4-L5`],
  contract: 'features/QA-12-1331-attention-overview/spec.md AC-4',
  expected: 'The overview refreshes once per burst instead of several times a second. (One GET /v1/attention per burst, ≥ 450 ms after its last event; at most one per 2 s during a continuous stream; the badge never shows an older value again; final badge and list equal the readback.)',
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


try {
  const admin = await workspaceAdmin({ http, browser, base, report, label: 'QA-12 administrator', check });
  const ctx = { http, key: admin.key, admin, check };
  const connectors = [];
  report.runs = [];
  // Three connectors whose endpoint is gone put three entries under Needs you; 21 more are plain.
  for (let i = 1; i <= 3; i++) {
    const id = await createConnector(ctx, { name: `QA-12 burst failing ${i}`, slug: `qa12-burst-failing-${i}`, baseUrl: env.QA_VENDOR });
    report.runs.push(await runApprovedRequest(ctx, { connectorId: id, path: '/gone', slug: `qa12-burst-failing-${i}-read` }));
    connectors.push(id);
  }
  for (let i = 1; i <= 21; i++) connectors.push(await createConnector(ctx, { name: `QA-12 burst plain ${i}`, slug: `qa12-burst-plain-${i}`, baseUrl: env.QA_VENDOR }));

  // Hide one existing entry for this user before opening the overview. Restoring
  // it during the burst makes the badge change once and leaves the reader and
  // administrator looking at the same final set.
  const initial = await http('/v1/attention', { key: admin.key });
  const target = initial.result?.items?.find(item => item.id === 'connector:' + connectors[0]);
  check('F-19 initial attention entry', true, initial.status === 200 && Boolean(target));
  const attentionKey = [target.id, target.class, target.reason].join('|');
  const snooze = await http('/v1/attention/snooze', { method: 'POST', key: admin.key,
    body: { attention_key: attentionKey, until: new Date(Date.now() + 3600000).toISOString() } });
  check('F-19 snooze initial entry', 200, snooze.status);
  const intakeCount = items => items.filter(item => item.reason === 'intake_collected')
    .reduce((count, item) => count + Math.max(1, item.counts.intake ?? 1), 0);
  const { context, page } = await overviewPage({ browser, base, admin, recordStream: true });
  const { events, fetches, statuses, errors } = await watchOverviewNetwork(await context.newCDPSession(page));
  await page.goto(base + admin.cockpit);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) await skip.click();
  const { surface, readRows, isLoaded } = await openAttentionSurface(page);
  report.attention_surface = surface;
  const beforeCount = surface === 'inbox' ? intakeCount(initial.result.items) : initial.result.items.length - 1;
  for (let attempt = 0; attempt < 20 && !(await isLoaded()); attempt++) await pause(500);
  check('F-20 overview loaded', true, await isLoaded());

  for (let i = 0; i < 40 && !events.some(e => e.event === 'hello'); i++) await pause(100);
  check('F-21 Cockpit received the event stream hello', true, events.some(e => e.event === 'hello'));
  const restoreNav = await openOverviewNavigation(page, surface);
  await page.evaluate(renderedOverviewCount, { sample: true, surface });
  await pause(3000);

  const patch = (id, n) => http('/v1/connectors/' + id, { method: 'PATCH', key: admin.key, body: { base_url: `${env.QA_VENDOR}/v${n}` } });
  const burst = { start: Date.now() };
  // The Inbox rail counts intake clips. The restored connector exercises the row update.
  const clipRequest = surface === 'inbox' ? {
    title: 'Burst capture', body: 'Synthetic attention sample', captured_at: now(), client_request_id: crypto.randomUUID(),
  } : null;
  const [restored, captured, ...burstAnswers] = await Promise.all([
    http('/v1/attention/unsnooze', { method: 'POST', key: admin.key, body: { attention_key: attentionKey } }),
    clipRequest ? http('/v1/intake/items', { method: 'POST', key: admin.key, body: clipRequest }) : null,
    ...connectors.map((id, i) => patch(id, i)),
  ]);
  if (captured) check('F-22 create one counted intake clip during the burst', 201, captured.status);
  check('F-22 restore entry during burst', 200, restored.status);
  report.burst_sent_ms = Date.now() - burst.start;
  check('F-22 burst: every PATCH /v1/connectors/{id} answered 200', true, burstAnswers.every(a => a.status === 200));
  await pause(4000);
  const continuous = { start: Date.now() };
  burst.end = continuous.start;
  for (let n = 0; n < 28; n++) {
    const started = Date.now();
    const answer = await patch(connectors[3 + (n % 21)], 100 + n);
    check(`F-23 stream: PATCH ${n + 1} answered 200`, 200, answer.status);
    await pause(Math.max(0, 200 - (Date.now() - started)));
  }
  await pause(3000);
  continuous.end = Date.now();
  const finalBadge = await page.evaluate(renderedOverviewCount, { surface });
  const badge = await page.evaluate(() => {
    clearInterval(window.__qaBadgeTimer);
    return window.__qaBadge;
  });
  await page.screenshot({ path: `${env.QA_RESULTS}/AC-4-badge.jpg`, type: 'jpeg', quality: 70 });
  await restoreNav();
  const visibleList = surface === 'inbox'
    ? await page.locator('[data-testid="inbox-page"] [data-slot="collection"] li[id]').evaluateAll(rows =>
      rows.filter(row => row.checkVisibility()).map(row => row.id.replace(/^.*?-(?=(?:attention|clips?):)/, '')))
    : (await readRows()).map(row => row.name);
  await page.screenshot({ path: `${env.QA_RESULTS}/AC-4-after.jpg`, type: 'jpeg', quality: 70 });
  await context.close();
  check('F-24 captured the live stream', [], errors);
  const independent = await http('/v1/attention', { key: admin.readerKey });
  check('F-25 read back final attention with the reader key', true,
    independent.status === 200 && Array.isArray(independent.result?.items));
  const readback = independent.result;
  let readerCount = readback.items.length;
  let readerRows = readback.items.map(item => item.subject?.name ?? item.id);
  if (surface === 'inbox') {
    const clips = await http('/v1/intake/items', { key: admin.readerKey });
    check('F-25 independently read the captured clip', [201, 200, [captured.result.id]],
      [captured.status, clips.status, clips.result?.items?.map(item => item.id)]);
    readerCount = intakeCount(readback.items);
    readerRows = [
      ...readback.items.filter(item => item.reason !== 'intake_collected').map(item => 'attention:' + item.id),
      ...clips.result.items.map(item => 'clip:' + item.id),
    ];
  }
  const phases = { burst, stream: continuous };
  const inPhases = t => t >= burst.start && t < continuous.end;
  const live = events.filter(e => e.event && !['hello', 'ping', 'shutdown'].includes(e.event));
  report.event_types = [...new Set(live.map(e => e.event))];
  const logged = attentionRequests(engineLogLines(env.QA_ENGINE_LOG), admin.prefix, burst.start, continuous.end);
  const observed = {
    phases, burst_sent: burstAnswers.length, before_count: beforeCount,
    events: live.filter(e => e.event.startsWith('connector.')).map(({ t, event, id }) => ({ t, event, id })),
    fetches: fetches.filter(inPhases),
    fetch_statuses: statuses.filter((_, i) => inPhases(fetches[i])),
    badge: badge.filter(s => s.t >= burst.start && s.t <= continuous.end),
    final: { badge: finalBadge, list: visibleList },
    readback: { count: readerCount, names: readerRows },
    engine_log_fetches: logged.length,
    engine_log_statuses: logged.map(event => event.status ?? event.status_code ?? null),
  };
  report.observed = observed;
  row.outcome_readback = `burst: ${observed.events.filter(e => e.t < burst.end).length} events, ${observed.fetches.filter(t => t < burst.end).length} fetches; stream: ${observed.events.filter(e => e.t >= burst.end).length} events, ${observed.fetches.filter(t => t >= burst.end).length} fetches; final badge ${finalBadge}, readback ${observed.readback.count}`;
  const verdict = liveDecision(observed, expectation);
  report.badge_sampling = verdict.sampling;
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
