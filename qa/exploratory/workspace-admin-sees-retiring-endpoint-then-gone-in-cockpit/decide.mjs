// Pure verdict of the journey workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit
// (QA-12 AC-1 and AC-3, features/QA-12-1331-attention-overview/spec.md, design.md next to it).
// `observed` is recorded by journey.mjs; the expectation is fixed before the run from the release
// notes v13.4.0 (release-notes.generated.ts#L2614 at the pinned commit) and the code lines the spec
// cites for exact values and wording. Rows are compared in order; the first deviating row decides.
import { cockpitDate, httpDate } from '../../lib/retiring-vendor.mjs';

// Owner decision on #1189: Inbox retirement sentences and existing connector badges.
export const WORDING = {
  en: { retiring: date => `Retires on ${date} – update now.`, gone: 'needs an update', forbiddenGone: 'The endpoint no longer exists',
    goneSentence: name => `The connector “${name}” needs an update`,
    retiringBadge: 'Retirement announced', goneBadge: 'Endpoint gone' },
  de: { retiring: date => `Läuft am ${date} aus – jetzt aktualisieren.`, gone: 'braucht eine Aktualisierung', forbiddenGone: 'Den Endpunkt gibt es nicht mehr',
    goneSentence: name => `Der Konnektor „${name}“ braucht eine Aktualisierung`,
    retiringBadge: 'Abschaltung angekündigt', goneBadge: 'Endpunkt gibt es nicht mehr' },
};
export const LANGUAGES = ['en', 'de'];

// AC-1: connector-placement.ts#L15-L20 (more than 30 days ahead → decide/notice), attention-readers.ts#L512-L522.
// AC-3: release note L2614 "moves from ‘retiring’ to ‘gone’"; connector-placement.ts#L16-L17 → failing/urgent.
export const EXPECTATION = {
  retiring: { class: 'decide', severity: 'notice', reason: 'needs_update', health_error_code: 'endpoint_deprecated' },
  gone: { class: 'failing', severity: 'urgent', reason: 'needs_update', health_error_code: 'endpoint_removed' },
};

// The main expectation flipped (spec quality rule "Mutation check"): the retiring connector is
// expected as an urgent failure, as if the announcement were a broken connector.
export const FLIPPED = { ...EXPECTATION, retiring: { ...EXPECTATION.retiring, class: 'failing', severity: 'urgent' } };

const has = (row, text) => typeof row?.text === 'string' && row.text.includes(text);
// A badge is a line of its own in the row (Collection status), separate from the error sentence.
const badge = (row, text) => typeof row?.text === 'string' && row.text.split('\n').some(line => line.trim() === text);
const goneWording = (row, w) => has(row, w.gone) || has(row, w.forbiddenGone) || badge(row, w.goneBadge);
const placement = item => item ? { class: item.class, severity: item.severity, reason: item.reason } : null;
const entry = item => item ? { class: item.class, severity: item.severity, reason: item.reason, deadline: item.deadline } : null;

// What a Cockpit row shows, as booleans, so expected and actual compare as plain values.
export function retiringView(row, language, deadline) {
  const w = WORDING[language];
  return { listed: Boolean(row), reason: has(row, w.retiring(cockpitDate(language, deadline))),
    badge: badge(row, w.retiringBadge), gone_wording: goneWording(row, w) };
}
export function goneView(row, language) {
  const w = WORDING[language];
  return { listed: Boolean(row), reason: typeof row?.name === 'string' && row.name.length > 0 && has(row, w.goneSentence(row.name)), badge: badge(row, w.goneBadge), retiring_badge: badge(row, w.retiringBadge) };
}

// observed: { sunset_ms, retiring: { attention, readback, log }, gone: { attention, readback },
//   missing: { attention, readback }, cockpit: { retiring: {en, de}, gone: {en, de}, missing: {en, de} } }
// attention = the item `connector:<id>` of GET /v1/attention (reader key) or null.
export function rows(observed, expectation = EXPECTATION) {
  const deadline = new Date(observed.sunset_ms).toISOString();
  const r = expectation.retiring;
  const g = expectation.gone;
  const out = [
    ['AC-1 R-1 GET /v1/attention holds the retiring connector as a decision with the Sunset as deadline',
      { class: r.class, severity: r.severity, reason: r.reason, deadline }, entry(observed.retiring.attention)],
    ['AC-1 R-2 readback with a separate admin key: health_error_code',
      { status: 200, health_error_code: r.health_error_code }, observed.retiring.readback],
    ['AC-1 R-3 Engine log: connector.endpoint.deprecated with this connector_id and sunset',
      { connector_id: observed.retiring.connector_id, sunset: httpDate(observed.sunset_ms) }, observed.retiring.log],
  ];
  for (const language of LANGUAGES) {
    out.push([`AC-1 R-4 Cockpit Inbox (${language}) shows the retirement date and badge, not the gone wording`,
      { listed: true, reason: true, badge: true, gone_wording: false },
      retiringView(observed.cockpit.retiring[language], language, deadline)]);
  }
  out.push(
    ['AC-3 G-1 GET /v1/attention after the 410: the same connector is an urgent failure',
      { class: g.class, severity: g.severity, reason: g.reason }, placement(observed.gone.attention)],
    ['AC-3 G-2 readback with a separate admin key: health_error_code', { status: 200, health_error_code: g.health_error_code }, observed.gone.readback],
  );
  for (const language of LANGUAGES) {
    out.push([`AC-3 G-3 Cockpit Inbox (${language}) shows the gone wording and badge, not "Retirement announced"`,
      { listed: true, reason: true, badge: true, retiring_badge: false }, goneView(observed.cockpit.gone[language], language)]);
  }
  out.push(['AC-3 N-1 negative control: a 404 is no "gone" (no endpoint_removed, no gone wording in the Cockpit)',
    { status: 200, endpoint_removed: false, en: false, de: false },
    { status: observed.missing.readback?.status, endpoint_removed: observed.missing.readback?.health_error_code === 'endpoint_removed',
      en: goneWording(observed.cockpit.missing.en, WORDING.en), de: goneWording(observed.cockpit.missing.de, WORDING.de) }]);
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function decide(observed, expectation = EXPECTATION) {
  const checks = [];
  for (const [id, expected, actual] of rows(observed, expectation)) {
    const holds = same(expected, actual);
    checks.push({ id, expected, actual, holds });
    if (!holds) return { status: 'failed', checks, deviation: { row: id, expected, actual } };
  }
  return { status: 'passed', checks, deviation: null };
}
