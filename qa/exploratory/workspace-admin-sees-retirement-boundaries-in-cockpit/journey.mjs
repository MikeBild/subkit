// QA-12 AC-2 (features/QA-12-1331-attention-overview/spec.md, design.md next to it): the
// boundaries of the retirement placement. Three connectors, one per case: Sunset 10 days ahead
// (inside the 30-day warning window), Sunset in the past, and Deprecation without a Sunset. Each runs
// one approved request step against the local synthetic vendor; GET /v1/attention and the connector
// readback with a second administrator's key and the Cockpit Inbox row (English and German) must
// agree per case.
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected result, fixed before the run: release notes v13.4.0 "Calmer overview" at the pinned commit
// (apps/cockpit/src/app/release-notes.generated.ts#L2611-L2614) with the exact numbers and wording of
// connector-placement.ts#L3, #L18-L20 and overview.ts#L303-L304, #L687-L689.
// Independent channels: the reader key, the Engine log (connector.endpoint.deprecated), the vendor
// fixture's own request log, and verify-log.py. The verdict is the pure decide() of decide.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { DAY_MS, sunsetPath, wholeSecond } from '../../lib/retiring-vendor.mjs';
import { connectorState, createConnector, deprecationEvent, engineClient, engineLogLines, readOverview,
  rowByName, runApprovedRequest, workspaceAdmin } from '../../lib/attention-journey.mjs';
import { CASES, EXPECTATION, FLIPPED, LANGUAGES, OFFSET_DAYS, decide } from './decide.mjs';

const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
if (!env.QA_VENDOR || !env.QA_VENDOR_LOG || !env.QA_ENGINE_LOG) throw new Error('QA_VENDOR, QA_VENDOR_LOG and QA_ENGINE_LOG are required');
export const ID = 'workspace-admin-sees-retirement-boundaries-in-cockpit';
// QA_FLIP_EXPECTATION=1 runs the mutation check live: the verdict must then be `failed`.
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const SRC = `https://github.com/MikeBild/subkit/blob/${PIN}/`;
const report = { started: now(), surface: 'Cockpit (Chromium, English and German) and HTTP', journey: ID,
  persona: 'Workspace administrator', http: [], attempts: [] };
const row = {
  id: ID, status: 'inconclusive', persona: 'Workspace administrator',
  goal: 'The administrator sees an announced retirement as urgent only inside the 30-day window, as a failure once the date has passed, and as a plain notice without a date.',
  action: 'Three connectors each run one approved request step; the vendor answers 200 with Deprecation and Sunset = now + 10 days, Sunset = yesterday, or no Sunset. A second administrator’s key reads /v1/attention and each connector back; the administrator opens the Cockpit Inbox in English and German.',
  expected_urls: [`${SRC}apps/cockpit/src/app/release-notes.generated.ts#L2611-L2614`, `${SRC}apps/engine/src/operator/core/connector-placement.ts#L3-L20`,
    `${SRC}apps/cockpit/src/lib/i18n/overview.ts#L303-L304`],
  contract: 'features/QA-12-1331-attention-overview/spec.md AC-2',
  expected: 'Sunset in 10 days: decide/urgent with “Retires on <date> – update now.” / „Läuft am <date> aus – jetzt aktualisieren.“; Sunset passed: failing/urgent with “Unavailable since <date>.” / „Seit <date> nicht mehr verfügbar.“; no Sunset: decide/notice with “Retiring soon.” / „Wird bald eingestellt.“; API and Inbox agree per case, with the retirement badge or the expired badge for the past case.',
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
  const clock = Date.now();
  const plan = Object.fromEntries(CASES.map(name => [name, {
    name: `QA-12 boundary ${name}`, slug: `qa12-${name}`,
    sunset_ms: OFFSET_DAYS[name] === null ? null : wholeSecond(clock + OFFSET_DAYS[name] * DAY_MS) }]));
  report.plan = plan;
  report.runs = [];
  const ids = {};
  for (const name of CASES) {
    const step = plan[name];
    ids[name] = await createConnector(ctx, { name: step.name, slug: step.slug, baseUrl: env.QA_VENDOR });
    report.runs.push(await runApprovedRequest(ctx, { connectorId: ids[name], slug: step.slug + '-read',
      path: step.sunset_ms === null ? '/deprecated' : sunsetPath(step.sunset_ms) }));
  }
  const views = {};
  for (const language of LANGUAGES) {
    const seen = await readOverview({ surface: "inbox", browser, base, admin, language, names: CASES.map(name => plan[name].name), results: env.QA_RESULTS, shot: 'AC-2-boundaries' });
    check(`F-9 Cockpit UI language ${language}`, language, String(seen.lang).slice(0, 2));
    views[language] = seen.rows;
  }
  const lines = engineLogLines(env.QA_ENGINE_LOG);
  const vendor = readFileSync(env.QA_VENDOR_LOG, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  report.vendor_requests = vendor;
  check('F-10 the vendor received the three request steps', 3, vendor.filter(r => r.case === 'sunset' || r.case === 'deprecated').length);
  const cases = {};
  for (const name of CASES) {
    const state = await connectorState({ http }, admin.readerKey, ids[name]);
    cases[name] = { connector_id: ids[name], sunset_ms: plan[name].sunset_ms, attention: state.attention, readback: state.readback,
      log: deprecationEvent(lines, ids[name]),
      cockpit: Object.fromEntries(LANGUAGES.map(language => [language, rowByName(views[language], plan[name].name)])) };
  }
  const observed = { cases };
  report.observed = observed;
  row.outcome_readback = CASES.map(name => `${name}: ${cases[name].attention?.class ?? '-'}/${cases[name].attention?.severity ?? '-'} deadline ${cases[name].attention?.deadline ?? '-'}`).join('; ');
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
