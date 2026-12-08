// Inbox migration authorized by the owner in #1190; attentionInboxItem supplies title and sentence.
// QA-12 AC-1 and AC-3 (features/QA-12-1331-attention-overview/spec.md, design.md next to it):
// a workspace administrator's connector meets a vendor that announces the endpoint's retirement
// 60 days ahead; the Inbox shows the date as a decision. The same connector is later answered
// with 410 Gone and moves from "retiring" to "gone". A second connector answered with 404 is the
// negative control.
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected result, fixed before the run: release notes v13.4.0 at the pinned commit,
// apps/cockpit/src/app/release-notes.generated.ts#L2614 "a connector whose deprecated endpoint is
// later removed now moves from ‘retiring’ to ‘gone’", with the exact values and wording of the code
// lines the spec cites (connector-placement.ts#L15-L20, overview.ts#L302-L303/#L686-L687,
// connector.ts#L132-L133/#L473-L474).
// Independent channels: GET /v1/attention and GET /v1/connectors/{id} with a second administrator's
// key, the Engine log (connector.endpoint.deprecated), the vendor fixture's own request log, and
// verify-log.py for every claimed call. The verdict is the pure decide() of decide.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { DAY_MS, sunsetPath, wholeSecond } from '../../lib/retiring-vendor.mjs';
import { connectorState, createConnector, deprecationEvent, engineClient, engineLogLines, readOverview,
  rowByName, runApprovedRequest, workspaceAdmin } from '../../lib/attention-journey.mjs';
import { EXPECTATION, FLIPPED, LANGUAGES, decide } from './decide.mjs';

const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
if (!env.QA_VENDOR || !env.QA_VENDOR_LOG || !env.QA_ENGINE_LOG) throw new Error('QA_VENDOR, QA_VENDOR_LOG and QA_ENGINE_LOG are required');
export const ID = 'workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit';
// QA_FLIP_EXPECTATION=1 runs the mutation check live: the verdict must then be `failed`.
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const SRC = `https://github.com/MikeBild/subkit/blob/${PIN}/`;
const report = { started: now(), surface: 'Cockpit (Chromium, English and German) and HTTP', journey: ID,
  persona: 'Workspace administrator', http: [], attempts: [] };
const row = {
  id: ID, status: 'inconclusive', persona: 'Workspace administrator',
  goal: 'The administrator sees a vendor’s announced retirement as a dated decision, and the connector as gone once the vendor removes the endpoint.',
  action: 'An approved request step runs through a connector whose vendor answers 200 with Deprecation and Sunset = now + 60 days; the administrator opens the Cockpit Inbox in English and German; the same connector is then answered with 410 Gone and the Inbox is opened again; a second connector answered with 404 is the negative control. A second administrator’s key reads /v1/attention and the connector back.',
  expected_urls: [`${SRC}apps/cockpit/src/app/release-notes.generated.ts#L2614`, `${SRC}apps/engine/src/operator/core/connector-placement.ts#L15-L20`,
    `${SRC}apps/cockpit/src/lib/i18n/overview.ts#L302-L303`],
  contract: 'features/QA-12-1331-attention-overview/spec.md AC-1, AC-3',
  expected: 'A connector whose deprecated endpoint is later removed now moves from ‘retiring’ to ‘gone’. (Retiring: decide/notice, deadline = Sunset, health_error_code endpoint_deprecated; gone: failing/urgent, health_error_code endpoint_removed. Both appear in Inbox with the connector title and localized needs-update sentence; a 404 is no “gone”.)',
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
async function cockpit(admin, names, shot) {
  const views = {};
  for (const language of LANGUAGES) {
    const seen = await readOverview({ browser, base, admin, language, names, results: env.QA_RESULTS, shot, surface: "inbox" });
    check(`F-9 Cockpit UI language ${language}`, language, String(seen.lang).slice(0, 2));
    views[language] = seen.rows;
  }
  return views;
}

try {
  const admin = await workspaceAdmin({ http, browser, base, report, label: 'QA-12 administrator', check });
  const ctx = { http, key: admin.key, admin, check };
  // Fixed before the run: Sunset = now + 60 days, whole seconds (the header has no milliseconds).
  const sunsetMs = wholeSecond(Date.now() + 60 * DAY_MS);
  const names = { retiring: 'QA-12 retiring vendor', missing: 'QA-12 missing path vendor' };
  const retiringId = await createConnector(ctx, { name: names.retiring, slug: 'qa12-retiring', baseUrl: env.QA_VENDOR });
  const missingId = await createConnector(ctx, { name: names.missing, slug: 'qa12-missing', baseUrl: env.QA_VENDOR });
  report.connectors = { retiring: retiringId, missing: missingId };

  // AC-1: retiring, more than 30 days ahead.
  report.runs = [await runApprovedRequest(ctx, { connectorId: retiringId, path: sunsetPath(sunsetMs), slug: 'qa12-retiring-read' })];
  const retiring = await connectorState({ http }, admin.readerKey, retiringId);
  const retiringRows = await cockpit(admin, [names.retiring], 'AC-1-retiring');
  const log = deprecationEvent(engineLogLines(env.QA_ENGINE_LOG), retiringId);

  // AC-3: the same connector, now answered with 410 Gone; the 404 connector as negative control.
  report.runs.push(await runApprovedRequest(ctx, { connectorId: retiringId, path: '/gone', slug: 'qa12-gone-read' }));
  report.runs.push(await runApprovedRequest(ctx, { connectorId: missingId, path: '/missing', slug: 'qa12-missing-read' }));
  const gone = await connectorState({ http }, admin.readerKey, retiringId);
  const missing = await connectorState({ http }, admin.readerKey, missingId);
  const goneRows = await cockpit(admin, [names.retiring], 'AC-3-gone');

  const vendor = readFileSync(env.QA_VENDOR_LOG, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  report.vendor_requests = vendor;
  check('F-10 the vendor received the three request steps', ['sunset', 'gone', 'missing'],
    ['sunset', 'gone', 'missing'].filter(kind => vendor.some(r => r.case === kind)));

  const pick = (views, name) => Object.fromEntries(LANGUAGES.map(language => [language, rowByName(views[language], name)]));
  const observed = {
    sunset_ms: sunsetMs,
    retiring: { connector_id: retiringId, attention: retiring.attention, readback: retiring.readback, log },
    gone: { connector_id: retiringId, attention: gone.attention, readback: gone.readback },
    missing: { connector_id: missingId, attention: missing.attention, readback: missing.readback },
    cockpit: { retiring: pick(retiringRows, names.retiring), gone: pick(goneRows, names.retiring), missing: pick(goneRows, names.missing) },
  };
  report.observed = observed;
  row.outcome_readback = `retiring: ${retiring.attention?.class ?? '-'}/${retiring.attention?.severity ?? '-'} deadline ${retiring.attention?.deadline ?? '-'}, ${retiring.readback.health_error_code ?? '-'}; after 410: ${gone.attention?.class ?? '-'}/${gone.attention?.severity ?? '-'}, ${gone.readback.health_error_code ?? '-'}; 404 control: ${missing.readback.health_error_code ?? '-'}`;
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
