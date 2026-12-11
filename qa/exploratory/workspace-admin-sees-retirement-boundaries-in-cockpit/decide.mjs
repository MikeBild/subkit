// Pure verdict of the journey workspace-admin-sees-retirement-boundaries-in-cockpit (QA-12 AC-2,
// features/QA-12-1331-attention-overview/spec.md, design.md next to it). Three connectors, one per
// case, because a connector already in needs_update is not flagged again (http-exchange.ts#L120).
// Exact values from connector-placement.ts#L3 (warning window 30 days), #L18-L20 at the pinned commit;
// the doc promise is the release note "Calmer overview" (release-notes.generated.ts#L2611-L2614).
// Rows are compared in order; the first deviating row decides `failed`.
import { cockpitDate, httpDate } from '../../lib/retiring-vendor.mjs';

export const LANGUAGES = ['en', 'de'];
export const CASES = ['soon', 'past', 'undated'];
// Sunset relative to the run's clock, in days (null = no Sunset header).
export const OFFSET_DAYS = { soon: 10, past: -1, undated: null };

// Owner decision on #1189: Inbox retirement sentences; existing connector badges.
export const WORDING = {
  en: { expiredBadge: 'Endpoint gone', retiringBadge: 'Retirement announced', gone: 'The endpoint no longer exists',
    retiring: date => `Retires on ${date} – update now.`, past: date => `Unavailable since ${date}.`, undated: 'Retiring soon.' },
  de: { expiredBadge: 'Endpunkt gibt es nicht mehr', retiringBadge: 'Abschaltung angekündigt', gone: 'Den Endpunkt gibt es nicht mehr',
    retiring: date => `Läuft am ${date} aus – jetzt aktualisieren.`, past: date => `Seit ${date} nicht mehr verfügbar.`, undated: 'Wird bald eingestellt.' },
};

export const EXPECTATION = {
  soon: { class: 'decide', severity: 'urgent' },
  past: { class: 'failing', severity: 'urgent' },
  undated: { class: 'decide', severity: 'notice' },
};

// The main expectation flipped (mutation check): 10 days ahead is expected outside the warning window.
export const FLIPPED = { ...EXPECTATION, soon: { class: 'decide', severity: 'notice' } };

const has = (row, text) => typeof row?.text === 'string' && row.text.includes(text);
// A badge is a line of its own in the row; matching the whole line keeps the German gone badge
// „Endpunkt gibt es nicht mehr“ apart from the reason „Den Endpunkt gibt es nicht mehr“.
const badge = (row, text) => typeof row?.text === 'string' && row.text.split('\n').some(line => line.trim() === text);

// What the Cockpit row of a case shows, as booleans: listed, the wording the case promises (dated or
// undated retirement, or the expired endpoint's failure badge), and the badges, so a row whose badge
// contradicts the API placement (gone on a pending retirement, "retirement announced" on an expired one)
// deviates.
export function caseView(name, row, language, deadline) {
  const w = WORDING[language];
  const listed = Boolean(row);
  if (name === 'past') return { listed, wording: has(row, w.past(cockpitDate(language, deadline))), gone_badge: badge(row, w.expiredBadge), retiring_badge: badge(row, w.retiringBadge) };
  const wording = name === 'soon' ? has(row, w.retiring(cockpitDate(language, deadline))) : has(row, w.undated);
  return { listed, wording, retiring_badge: badge(row, w.retiringBadge),
    gone_wording: badge(row, w.expiredBadge) || has(row, w.gone) };
}
// What each case's row must show; the forthcoming and undated retirements are decisions, not gone.
export const PROMISED_VIEW = {
  soon: { listed: true, wording: true, retiring_badge: true, gone_wording: false },
  undated: { listed: true, wording: true, retiring_badge: true, gone_wording: false },
  past: { listed: true, wording: true, gone_badge: true, retiring_badge: false },
};

// observed: { cases: { <name>: { connector_id, sunset_ms|null, attention, readback, log, cockpit: {en, de} } } }
export function rows(observed, expectation = EXPECTATION) {
  const out = [];
  for (const name of CASES) {
    const seen = observed.cases[name];
    if (!seen) { out.push([`AC-2 ${name} case recorded`, true, false]); continue; }
    const deadline = seen.sunset_ms === null ? null : new Date(seen.sunset_ms).toISOString();
    const item = seen.attention;
    out.push(
      [`AC-2 B-1 ${name}: GET /v1/attention class, severity and deadline`,
        { ...expectation[name], reason: 'needs_update', deadline },
        item ? { class: item.class, severity: item.severity, reason: item.reason, deadline: item.deadline } : null],
      [`AC-2 B-2 ${name}: readback with a separate admin key`, { status: 200, health_error_code: 'endpoint_deprecated' }, seen.readback],
      [`AC-2 B-3 ${name}: Engine log connector.endpoint.deprecated`,
        { connector_id: seen.connector_id, sunset: seen.sunset_ms === null ? null : httpDate(seen.sunset_ms) }, seen.log],
    );
    for (const language of LANGUAGES) {
      out.push([`AC-2 B-4 ${name}: the Cockpit row (${language}) agrees with the API`, PROMISED_VIEW[name],
        caseView(name, seen.cockpit?.[language] ?? null, language, deadline)]);
    }
  }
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
