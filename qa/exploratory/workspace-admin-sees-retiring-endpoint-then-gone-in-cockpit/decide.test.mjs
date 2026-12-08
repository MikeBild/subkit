// Mutation check (spec quality rule) and one test per single deviation for the pure verdict of
// workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit. The observation below is the one the
// spec promises (built from the fixed wording, not from a run). Live variant:
// QA_FLIP_EXPECTATION=1 bash local.sh <results> must report `failed`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, WORDING, decide, goneView, retiringView, rows } from './decide.mjs';

const SUNSET = Date.UTC(2028, 2, 10);
const DEADLINE = new Date(SUNSET).toISOString();
const row = (name, ...parts) => ({ name, text: [name, ...parts].join('\n') });

function promised() {
  return {
    sunset_ms: SUNSET,
    retiring: {
      connector_id: 'c-1',
      attention: { id: 'connector:c-1', class: 'decide', severity: 'notice', reason: 'needs_update', deadline: DEADLINE },
      readback: { status: 200, health_error_code: 'endpoint_deprecated' },
      log: { connector_id: 'c-1', sunset: 'Fri, 10 Mar 2028 00:00:00 GMT' },
    },
    gone: {
      connector_id: 'c-1',
      attention: { id: 'connector:c-1', class: 'failing', severity: 'urgent', reason: 'needs_update', deadline: null },
      readback: { status: 200, health_error_code: 'endpoint_removed' },
    },
    missing: { connector_id: 'c-2', attention: null, readback: { status: 200, health_error_code: null } },
    cockpit: {
      retiring: { en: row('QA-12 retiring', 'Retirement announced', 'Retires on Mar 10, 2028 – update now.'),
        de: row('QA-12 retiring', 'Abschaltung angekündigt', 'Läuft am 10.03.2028 aus – jetzt aktualisieren.') },
      gone: { en: row('QA-12 retiring', 'Endpoint gone', 'The connector “QA-12 retiring” needs an update'),
        de: row('QA-12 retiring', 'Endpunkt gibt es nicht mehr', 'Der Konnektor „QA-12 retiring“ braucht eine Aktualisierung') },
      missing: { en: null, de: null },
    },
  };
}

test('the promised observation passes and fails with the main expectation flipped', () => {
  const verdict = decide(promised(), EXPECTATION);
  assert.equal(verdict.status, 'passed', JSON.stringify(verdict.deviation));
  assert.equal(verdict.checks.length, 10);
  const flipped = decide(promised(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-1 R-1 /);
});

test('the historical Overview recording fails the owner-approved Inbox contract', () => {
  const recorded = () => JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
  const verdict = decide(recorded(), EXPECTATION);
  assert.equal(verdict.status, 'failed');
  assert.match(verdict.deviation.row, /^AC-1 R-4 /);
  const flipped = decide(recorded(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-1 R-1 /);
});

test('the German gone badge is its own line, not the reason that contains the same words', () => {
  const reasonOnly = row('QA-12 retiring', 'Der Konnektor „QA-12 retiring“ braucht eine Aktualisierung');
  assert.deepEqual(goneView(reasonOnly, 'de'), { listed: true, reason: true, badge: false, retiring_badge: false });
});

test('the date in the Cockpit wording is the Sunset day in the UI language', () => {
  assert.deepEqual(retiringView(promised().cockpit.retiring.en, 'en', DEADLINE), { listed: true, reason: true, badge: true, gone_wording: false });
  assert.deepEqual(retiringView(promised().cockpit.retiring.de, 'de', DEADLINE).reason, true);
  assert.equal(retiringView(row('x', 'Endpoint retires on Mar 11, 2028'), 'en', DEADLINE).reason, false);
  assert.equal(WORDING.de.retiring('10.03.2028'), 'Läuft am 10.03.2028 aus – jetzt aktualisieren.');
});

test('a missing row is reported as not listed, never as a pass', () => {
  assert.deepEqual(retiringView(null, 'en', DEADLINE), { listed: false, reason: false, badge: false, gone_wording: false });
  assert.deepEqual(goneView(undefined, 'de'), { listed: false, reason: false, badge: false, retiring_badge: false });
});

const deviations = [
  ['retiring shown as an urgent failure', o => { o.retiring.attention.class = 'failing'; }, /^AC-1 R-1 /],
  ['deadline is not the Sunset instant', o => { o.retiring.attention.deadline = '2028-03-11T00:00:00.000Z'; }, /^AC-1 R-1 /],
  ['no attention entry at all', o => { o.retiring.attention = null; }, /^AC-1 R-1 /],
  ['readback without endpoint_deprecated', o => { o.retiring.readback.health_error_code = null; }, /^AC-1 R-2 /],
  ['Engine log without the deprecation event', o => { o.retiring.log = null; }, /^AC-1 R-3 /],
  ['Engine log with another sunset', o => { o.retiring.log.sunset = 'Sat, 11 Mar 2028 00:00:00 GMT'; }, /^AC-1 R-3 /],
  ['English retirement row reads the gone error sentence', o => { o.cockpit.retiring.en.text += '\nThe connector “QA-12 retiring” needs an update'; }, /^AC-1 R-4 Cockpit Inbox \(en\)/],
  ...['en', 'de'].map(lang => [`retiring row (${lang}) also carries the gone badge`,
    o => { o.cockpit.retiring[lang].text += '\n' + WORDING[lang].goneBadge; }, new RegExp(`^AC-1 R-4 Cockpit Inbox \\(${lang}\\)`)]),
  ['German row without the badge', o => { o.cockpit.retiring.de.text = o.cockpit.retiring.de.text.replace('Abschaltung angekündigt', ''); }, /^AC-1 R-4 Cockpit Inbox \(de\)/],
  ['410 leaves the connector a decision', o => { o.gone.attention.class = 'decide'; o.gone.attention.severity = 'notice'; }, /^AC-3 G-1 /],
  ['410 readback stays endpoint_deprecated', o => { o.gone.readback.health_error_code = 'endpoint_deprecated'; }, /^AC-3 G-2 /],
  ['gone row still shows "Retirement announced"', o => { o.cockpit.gone.en.text += '\nRetirement announced'; }, /^AC-3 G-3 Cockpit Inbox \(en\)/],
  ['German gone row without the badge line', o => { o.cockpit.gone.de = row('QA-12 retiring', 'Der Konnektor „QA-12 retiring“ braucht eine Aktualisierung'); }, /^AC-3 G-3 Cockpit Inbox \(de\)/],
  ['German gone row missing', o => { o.cockpit.gone.de = null; }, /^AC-3 G-3 Cockpit Inbox \(de\)/],
  ['404 readback failed', o => { o.missing.readback = { status: 500, health_error_code: null }; }, /^AC-3 N-1 /],
  ...['de', 'en'].map(lang => ['404 row has the gone badge in ' + lang, o => { o.cockpit.missing[lang] = row('QA-12 missing', WORDING[lang].goneBadge); }, /^AC-3 N-1 /]),
  ['404 turns into endpoint_removed', o => { o.missing.readback.health_error_code = 'endpoint_removed'; }, /^AC-3 N-1 /],
  ['404 row reads "gone" in German', o => { o.cockpit.missing.de = row('QA-12 missing', 'Der Konnektor „QA-12 retiring“ braucht eine Aktualisierung'); }, /^AC-3 N-1 /],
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

// Validate the real recording beyond the first UI mismatch. Only the owner-replaced
// sentence boolean is excluded; API, admin readback, logs, presence and badges remain exact.
const historical = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url))).observed;
for (const [id, expected, actual] of rows(historical, EXPECTATION)) {
  test(`historical evidence: ${id}`, () => {
    const unchanged = value => {
      if (!/^AC-(1 R-4|3 G-3) /.test(id)) return value;
      const { reason: replacedSentence, ...evidence } = value;
      return evidence;
    };
    assert.deepEqual(unchanged(actual), unchanged(expected), id);
  });
}
