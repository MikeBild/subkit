// Mutation check (spec quality rule) and single deviations for the pure verdict of
// workspace-admin-sees-retirement-boundaries-in-cockpit (QA-12 AC-2). The observation below is the
// one the spec promises (built from the fixed wording, not from a run). Live variant:
// QA_FLIP_EXPECTATION=1 bash local.sh <results> must report `failed`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CASES, EXPECTATION, FLIPPED, OFFSET_DAYS, caseView, decide, rows } from './decide.mjs';

const SOON = Date.UTC(2026, 11, 8);
const PAST = Date.UTC(2026, 10, 27);
const iso = ms => new Date(ms).toISOString();
const row = (...parts) => ({ text: parts.join('\n') });

function promised() {
  const one = (id, sunset_ms, cls, severity, cockpit, sunset) => ({ connector_id: id, sunset_ms,
    attention: { id: 'connector:' + id, class: cls, severity, reason: 'needs_update', deadline: sunset_ms === null ? null : iso(sunset_ms) },
    readback: { status: 200, health_error_code: 'endpoint_deprecated' }, log: { connector_id: id, sunset }, cockpit });
  return { cases: {
    soon: one('c-soon', SOON, 'decide', 'urgent', { en: row('Retirement announced', 'QA-12 soon', 'Retires on Dec 8, 2026 – update now.'), de: row('Abschaltung angekündigt', 'QA-12 soon', 'Läuft am 08.12.2026 aus – jetzt aktualisieren.') }, 'Tue, 08 Dec 2026 00:00:00 GMT'),
    past: one('c-past', PAST, 'failing', 'urgent', { en: row('QA-12 past', 'Endpoint gone', 'Unavailable since Nov 27, 2026.'), de: row('QA-12 past', 'Endpunkt gibt es nicht mehr', 'Seit 27.11.2026 nicht mehr verfügbar.') }, 'Fri, 27 Nov 2026 00:00:00 GMT'),
    undated: one('c-undated', null, 'decide', 'notice', { en: row('Retirement announced', 'QA-12 undated', 'Retiring soon.'),
      de: row('Abschaltung angekündigt', 'QA-12 undated', 'Wird bald eingestellt.') }, null),
  } };
}

test('the promised observation passes and fails with the main expectation flipped', () => {
  const verdict = decide(promised(), EXPECTATION);
  assert.equal(verdict.status, 'passed', JSON.stringify(verdict.deviation));
  assert.equal(verdict.checks.length, 15);
  const flipped = decide(promised(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-2 B-1 soon/);
});

test('the historical overview recording does not satisfy the owner-approved Inbox contract', () => {
  const recorded = () => JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
  assert.equal(decide(recorded(), EXPECTATION).status, 'failed');
  assert.match(decide(recorded(), EXPECTATION).deviation.row, /^AC-2 B-4 soon/);
  assert.match(decide(recorded(), FLIPPED).deviation.row, /^AC-2 B-1 soon/);
});

test('the cases sit inside the warning window, in the past and without a Sunset', () => {
  assert.deepEqual(CASES, ['soon', 'past', 'undated']);
  assert.ok(OFFSET_DAYS.soon > 0 && OFFSET_DAYS.soon < 30);
  assert.ok(OFFSET_DAYS.past < 0);
  assert.equal(OFFSET_DAYS.undated, null);
});

test('caseView never passes a missing row', () => {
  assert.deepEqual(caseView('soon', null, 'en', iso(SOON)), { listed: false, wording: false, retiring_badge: false, gone_wording: false });
  assert.deepEqual(caseView('past', null, 'de', iso(PAST)), { listed: false, wording: false, gone_badge: false, retiring_badge: false });
  assert.deepEqual(caseView('undated', row('x'), 'en', null), { listed: true, wording: false, retiring_badge: false, gone_wording: false });
});

const deviations = [
  ['10 days ahead shown as notice', o => { o.cases.soon.attention.severity = 'notice'; }, /^AC-2 B-1 soon/],
  ['past Sunset still a decision', o => { o.cases.past.attention.class = 'decide'; }, /^AC-2 B-1 past/],
  ['undated entry carries a deadline', o => { o.cases.undated.attention.deadline = iso(SOON); }, /^AC-2 B-1 undated/],
  ['undated entry missing', o => { o.cases.undated.attention = null; }, /^AC-2 B-1 undated/],
  ['readback not endpoint_deprecated', o => { o.cases.past.readback.health_error_code = 'endpoint_removed'; }, /^AC-2 B-2 past/],
  ['no Engine log event', o => { o.cases.soon.log = null; }, /^AC-2 B-3 soon/],
  ['Engine log invents a sunset', o => { o.cases.undated.log.sunset = 'x'; }, /^AC-2 B-3 undated/],
  ['English soon row has another date', o => { o.cases.soon.cockpit.en = row('Endpoint retires on Dec 9, 2026'); }, /^AC-2 B-4 soon: the Cockpit row \(en\)/],
  ['German undated row without the wording', o => { o.cases.undated.cockpit.de = row('QA-12 undated'); }, /^AC-2 B-4 undated: the Cockpit row \(de\)/],
  ...['de', 'en'].map(lang => ['past row marked healthy in ' + lang, o => { o.cases.past.cockpit[lang] = row('Healthy'); }, /^AC-2 B-4 past/]),
  // Round-2 acceptance S-3: the badge must agree with the API placement, not only the reason sentence.
  ...['soon', 'undated'].flatMap(name => [
    ['en', 'Retirement announced', 'Endpoint gone'], ['de', 'Abschaltung angekündigt', 'Endpunkt gibt es nicht mehr'],
  ].map(([lang, from, to]) => [`${name} row (${lang}) carries the gone badge instead of the retirement badge`,
    o => { o.cases[name].cockpit[lang].text = o.cases[name].cockpit[lang].text.replace(from, to); },
    new RegExp(`^AC-2 B-4 ${name}: the Cockpit row \\(${lang}\\)`)])),
  ['soon row carries both badges', o => { o.cases.soon.cockpit.en.text += '\nEndpoint gone'; }, /^AC-2 B-4 soon: the Cockpit row \(en\)/],
  ['undated row adds the gone reason', o => { o.cases.undated.cockpit.de.text += '\nDen Endpunkt gibt es nicht mehr'; }, /^AC-2 B-4 undated: the Cockpit row \(de\)/],
  ['past row also says retirement announced', o => { o.cases.past.cockpit.en.text += '\nRetirement announced'; }, /^AC-2 B-4 past: the Cockpit row \(en\)/],
  ['past row not listed', o => { o.cases.past.cockpit.de = null; }, /^AC-2 B-4 past: the Cockpit row \(de\)/],
  ['a case not recorded', o => { delete o.cases.past; }, /^AC-2 past case recorded/],
];
for (const [name, mutate, expected] of deviations) {
  test(`a single deviation fails at its own row: ${name}`, () => {
    const observed = promised();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, expected);
  });
}
// The badge replays of acceptance S-3, applied to the recorded v13.4.0 run itself.
for (const [name, lang, from, to] of [['soon', 'en', 'Retirement announced', 'Endpoint gone'], ['soon', 'de', 'Abschaltung angekündigt', 'Endpunkt gibt es nicht mehr'],
  ['undated', 'en', 'Retirement announced', 'Endpoint gone'], ['undated', 'de', 'Abschaltung angekündigt', 'Endpunkt gibt es nicht mehr']]) {
  test(`the historical observation with a gone badge on the ${name} row (${lang}) has contradictory B-4 badges`, () => {
    const observed = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
    const text = observed.cases[name].cockpit[lang].text;
    assert.ok(text.split('\n').includes(from));
    observed.cases[name].cockpit[lang].text = text.replace(from, to);
    const seen = observed.cases[name];
    const view = caseView(name, seen.cockpit[lang], lang, seen.attention.deadline);
    assert.equal(view.retiring_badge, false);
    assert.equal(view.gone_wording, true);
  });
}

// Validate the real recording beyond the first UI mismatch. Only the owner-replaced
// sentence boolean is excluded; API, admin readback, logs, presence and badges remain exact.
const historical = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
for (const [id, expected, actual] of rows(historical, EXPECTATION)) {
  test(`historical evidence: ${id}`, () => {
    const unchanged = value => {
      if (!/^AC-2 B-4 /.test(id)) return value;
      const { wording: replacedSentence, ...evidence } = value;
      return evidence;
    };
    assert.deepEqual(unchanged(actual), unchanged(expected), id);
  });
}
