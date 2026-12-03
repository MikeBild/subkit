// QA-15 journey (justified rejection): a problem report reaches the workspace inbox only when the
// person files it signed in in the browser; the person's API key and a system account are refused
// with 403 human_confirmation_required and file nothing. Row J1 in
// qa/exploratory/reference-desktop-rules-schedules/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { docChapter, firstDeviation as first, itemsOf, systemAccount } from '../../lib/doc-journey.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'person-files-problem-report-only-from-browser-session';
export const EXPECTATION = 'refused';
export const CALLERS = ['person-api-key', 'system-account'];
const doc = docChapter('reference-desktop-rules-schedules', 'routes');

/** The fixed rows of design.md J1 in order. `refused`: each non-browser caller gets 403
 * human_confirmation_required and its marker is absent from the inbox; the browser report is filed
 * (201 with id and intake_item_id) and is in the inbox exactly once under that item id. */
export function rows(o, expectation = EXPECTATION) {
  const inbox = o.inbox ?? [];
  const count = marker => inbox.filter(item => String(item.body ?? '').includes(marker) || String(item.title ?? '').includes(marker)).length;
  const callers = CALLERS.flatMap(caller => {
    const r = o.refused?.[caller] ?? {};
    return expectation === 'refused'
      ? [{ row: `${caller}: HTTP status`, expected: 403, actual: r.status ?? null },
         { row: `${caller}: code`, expected: 'human_confirmation_required', actual: r.body?.code ?? null },
         { row: `${caller}: reports in the inbox`, expected: 0, actual: count(r.marker) }]
      : [{ row: `${caller}: HTTP status`, expected: 201, actual: r.status ?? null },
         { row: `${caller}: reports in the inbox`, expected: 1, actual: count(r.marker) }];
  });
  const b = o.browser ?? {};
  const filed = inbox.filter(item => String(item.body ?? '').includes(b.marker) || String(item.title ?? '').includes(b.marker));
  return [...callers,
    { row: 'browser: HTTP status', expected: 201, actual: b.status ?? null },
    { row: 'browser: report id', expected: b.clientRequestId ?? null, actual: b.body?.id ?? null },
    { row: 'browser: not a replay', expected: false, actual: b.body?.replayed ?? null },
    { row: 'browser: reports in the inbox', expected: 1, actual: filed.length },
    { row: 'browser: inbox item id', expected: b.body?.intake_item_id ?? null, actual: filed[0]?.id ?? null },
    { row: 'browser: inbox item category', expected: 'feedback', actual: filed[0]?.category ?? null }];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) => first(rows(o, expectation));
/** Pure verdict over the fixed rows. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API (person API key, system account key, Cockpit browser session)';
  const row = { id: ID, status: 'inconclusive',
    persona: 'Workspace member',
    goal: 'A problem report reaches the workspace inbox only when the person files it signed in in the browser; a script with the person\'s API key or a system account cannot file one in their name.',
    action: 'POST /v1/feedback (kind bug, own marker each) with the person\'s API key, then with a system account\'s key, then from the person\'s Cockpit browser session; a separate workspace-admin key lists the feedback inbox; the Engine log is checked independently.',
    expected: '"POST /v1/feedback | A person in a browser session | Files a report in the workspace inbox." and "Routes that need a browser session answer other callers with 403 human_confirmation_required." (Routes)',
    ...doc.cite(28, '`POST /v1/feedback` | A person in a browser session | Files a report in the workspace inbox.'),
    contract: 'features/QA-15-docs-reference-desktop-rules-schedules/spec.md AC-1, AC-3; design.md row J1' };
  await runJourney(row, async () => {
    const { key, reader } = await journey.owner();
    const system = await systemAccount(journey, key, 'QA report bot');
    const report = (marker, clientRequestId = randomUUID()) => ({ kind: 'bug', client_request_id: clientRequestId,
      message: `Export button does nothing (${marker})`, diagnostics: { client_kind: 'browser', route: '/cockpit' } });
    const refused = {};
    for (const [caller, callerKey] of [['person-api-key', key], ['system-account', system.key]]) {
      const marker = 'qa-report-' + caller + '-' + randomUUID().slice(0, 8);
      const { status, result } = await journey.api('/v1/feedback', { key: callerKey, method: 'POST', body: report(marker) });
      refused[caller] = { marker, status, body: result };
    }
    const marker = 'qa-report-browser-' + randomUUID().slice(0, 8);
    const clientRequestId = randomUUID();
    const filed = await journey.api(journey.prefix() + '/v1/feedback', { session: true, method: 'POST', body: report(marker, clientRequestId) });
    const listed = await journey.ok('/v1/intake/items?category=feedback&limit=100', { key: reader });
    const inbox = itemsOf(listed).map(item => ({ id: item.id, category: item.category ?? null, title: item.title ?? null,
      body: item.body ?? item.text ?? null }));
    const observed = { refused, browser: { marker, clientRequestId, status: filed.status, body: filed.result }, inbox };
    row.observed = observed;
    row.outcome_readback = CALLERS.map(c => `${c}: HTTP ${refused[c].status} ${refused[c].body?.code ?? ''}`).join('; ') +
      `; browser: HTTP ${filed.status} replayed=${filed.result?.replayed}; admin reader inbox: ${inbox.length} feedback item(s), ` +
      `browser marker ${inbox.filter(i => String(i.body).includes(marker) || String(i.title).includes(marker)).length}x.`;
    const expectation = flipped() ? 'accepted' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
