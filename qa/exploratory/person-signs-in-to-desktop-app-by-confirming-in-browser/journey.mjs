// QA-15 journey (success): the person signs SubKit Desktop in by confirming the request in their
// signed-in browser; the app exchanges the code without a cookie and gets its own Cockpit session as
// a desktop device of that person. Row J4 in qa/exploratory/reference-desktop-rules-schedules/design.md;
// expected values fixed before the run.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { docChapter, firstDeviation as first, itemsOf } from '../../lib/doc-journey.mjs';
import { createJourney, flipped, now, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'person-signs-in-to-desktop-app-by-confirming-in-browser';
export const EXPECTATION = 'signed-in';
export const CONFIRM_PATH = '/v1/identity/desktop-login/confirm';
export const CALLBACK = 'subkit://callback';
const doc = docChapter('reference-desktop-rules-schedules', 'routes');

const installationsOf = read => Array.isArray(read?.body?.installations) ? read.body.installations : [];

/** The fixed rows of design.md J4 in order. `signed-in`: the start redirects to the confirmation page,
 * the person's browser sees the page and their `approve` returns to the app's callback with a code and
 * the app's own state; the exchange without a cookie answers 200 with the installation's Cockpit path
 * and a session cookie and no API key; that new session is the person's and lists itself as a desktop
 * device; the person's browser session lists the same installation; the admin reader's audit log holds
 * the completed sign-in for it, by the person. `refused` (flipped): the exchange is refused. */
export function rows(o, expectation = EXPECTATION) {
  const x = o.exchange ?? {};
  const id = x.body?.installation_id ?? null;
  const exchange = expectation === 'signed-in'
    ? [{ row: 'exchange: HTTP status', expected: 200, actual: x.status ?? null },
       { row: 'exchange: cockpit path of the installation', expected: id && `/cockpit/i/${id}/`, actual: x.body?.cockpit_path ?? null },
       { row: 'exchange: session cookie', expected: true, actual: x.cookie === true },
       { row: 'exchange: no API key in the answer', expected: [], actual: Object.keys(x.body ?? {}).filter(k => /key|token/i.test(k)) }]
    : [{ row: 'exchange: HTTP status', expected: 401, actual: x.status ?? null }];
  const own = installationsOf(o.desktop?.installations).find(i => i.id === id);
  return [
    { row: 'start: redirect to the confirmation page', expected: [302, CONFIRM_PATH], actual: [o.start?.status ?? null, o.start?.path ?? null] },
    { row: 'confirm page: shown to the person', expected: [200, true], actual: [o.page?.status ?? null, o.page?.form === true] },
    { row: 'decision: back to the app with a code', expected: [303, CALLBACK, true, o.state ?? null],
      actual: [o.decision?.status ?? null, o.decision?.target ?? null, o.decision?.code === true, o.decision?.state ?? null] },
    ...exchange,
    { row: 'desktop session: the person', expected: o.personId ?? null, actual: o.desktop?.whoami ?? null },
    { row: 'desktop session: lists itself as a desktop device', expected: 'desktop', actual: own?.kind ?? null },
    { row: 'browser session: lists the desktop device', expected: true,
      actual: Boolean(id) && installationsOf(o.browser?.installations).some(i => i.id === id) },
    { row: 'audit: completed desktop sign-in by the person', expected: [o.personId ?? null],
      actual: (o.audit ?? []).filter(e => e.resource_id === id).map(e => e.actor_id) },
  ];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) => first(rows(o, expectation));
/** Pure verdict over the fixed rows. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

/** One raw call with manual redirects and an optional cookie, recorded for the Engine-log check. */
async function call(journey, path, { method = 'GET', cookie, json, form } = {}) {
  const base = process.env.QA_BASE;
  const response = await fetch(base + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { connection: 'close', ...(cookie ? { cookie, origin: base } : {}),
      ...(json ? { 'content-type': 'application/json' } : {}),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    ...(json ? { body: JSON.stringify(json) } : {}), ...(form ? { body: new URLSearchParams(form).toString() } : {}) });
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  journey.report.http.push({ at: now(), method, path: new URL(path, base).pathname, status: response.status, code: body?.code ?? null });
  const cookies = response.headers.getSetCookie().map(c => c.split(';')[0]);
  return { status: response.status, body, text, location: response.headers.get('location'), cookie: cookies[0] ?? null };
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API (desktop sign-in routes without a cookie, the person\'s browser session, admin reader key)';
  const row = { id: ID, status: 'inconclusive',
    persona: 'Desktop user',
    goal: 'The person signs SubKit Desktop in by confirming the request in the browser where they are signed in, and the app gets its own Cockpit session as a desktop device of that person.',
    action: 'The desktop app opens GET /v1/identity/desktop-login/start (PKCE S256, subkit://callback); the person\'s signed-in browser session opens the confirmation page and posts approve; the app exchanges the code with its verifier at POST /v1/identity/desktop-session without a cookie; the new session reads whoami and GET /v1/cockpit/installations; the person\'s browser session lists its installations; a separate admin key reads the audit log; the Engine log is checked independently.',
    expected: '"Starts a desktop sign-in and redirects to the confirmation page." (line 29); "GET and POST /v1/identity/desktop-login/confirm | The person in the browser | Shows the confirmation page and takes the decision." (line 30); "POST /v1/identity/desktop-session | The desktop app, without a cookie | Exchanges the sign-in code for a Cockpit session." (line 31); "Returns installations with every installation of the person." (line 32)',
    ...doc.cite(31, '`POST /v1/identity/desktop-session` | The desktop app, without a cookie | Exchanges the sign-in code for a Cockpit session.'),
    contract: 'features/QA-15-docs-reference-desktop-rules-schedules/spec.md AC-1, AC-3; design.md row J4' };
  await runJourney(row, async () => {
    const { key, reader, ownerId } = await journey.owner();
    // The desktop app (at the version the Engine advertises as its minimum) opens the start in the browser.
    const appVersion = (await journey.ok('/.well-known/service-descriptor.json')).clients?.desktop?.min_version;
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(24).toString('base64url');
    const query = new URLSearchParams({ code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256', state, device_id: randomUUID(), device_label: 'QA desktop of the person', redirect_uri: CALLBACK, ...(appVersion && { app_version: appVersion }) });
    const started = await call(journey, '/v1/identity/desktop-login/start?' + query);
    const confirmUrl = started.location && new URL(started.location, process.env.QA_BASE);
    const observed = row.observed = { personId: ownerId, state,
      start: { status: started.status, path: confirmUrl?.pathname ?? null } };
    if (!confirmUrl) throw new Error('desktop sign-in start HTTP ' + started.status);
    // The browser is not signed in on the normal Cockpit yet: the confirmation page sends it to the
    // sign-in, where the person picks the API-key sign-in and enters their key.
    const toLogin = await call(journey, confirmUrl.pathname + confirmUrl.search);
    const loginUrl = toLogin.location && new URL(toLogin.location, process.env.QA_BASE);
    if (!loginUrl) throw new Error('confirmation page without a session HTTP ' + toLogin.status);
    const choice = await call(journey, loginUrl.pathname + loginUrl.search);
    let browserCookie = null;
    for (const href of [...choice.text.matchAll(/href="([^"]*\/v1\/identity\/login\/start\?provider=[^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'))) {
      const option = new URL(href, process.env.QA_BASE);
      const form = await call(journey, option.pathname + option.search);
      if (!form.text.includes('name="api_key"')) continue;
      const signedIn = await call(journey, '/v1/identity/login/start', { method: 'POST', form: {
        provider: option.searchParams.get('provider'), login_state: option.searchParams.get('login_state'), api_key: key } });
      if (signedIn.cookie && new URL(signedIn.location ?? '/', process.env.QA_BASE).pathname === CONFIRM_PATH) browserCookie = signedIn.cookie;
      break;
    }
    if (!browserCookie) throw new Error('API-key sign-in in the browser did not return to the confirmation page');
    const page = await call(journey, confirmUrl.pathname + confirmUrl.search, { cookie: browserCookie });
    const csrf = /name="csrf_token"[^>]*value="([^"]+)"/.exec(page.text)?.[1] ?? /value="([^"]+)"[^>]*name="csrf_token"/.exec(page.text)?.[1];
    observed.page = { status: page.status, form: Boolean(csrf) && page.text.includes('name="request"') };
    if (!csrf) throw new Error('confirmation page HTTP ' + page.status + ' without its form');
    const decided = await call(journey, CONFIRM_PATH, { method: 'POST', cookie: browserCookie,
      form: { request: confirmUrl.searchParams.get('request'), csrf_token: csrf.replaceAll('&amp;', '&'), decision: 'approve' } });
    const target = decided.location && new URL(decided.location);
    const code = target?.searchParams.get('code') ?? null;
    observed.decision = { status: decided.status, target: target ? target.protocol + '//' + target.host + target.pathname : null,
      code: Boolean(code), state: target?.searchParams.get('state') ?? null };
    // The desktop app exchanges the code from its main process, without a cookie.
    const exchanged = await call(journey, '/v1/identity/desktop-session', { method: 'POST',
      json: { code: code ?? 'x'.repeat(43), code_verifier: verifier, state, ...(appVersion && { app_version: appVersion }) } });
    observed.exchange = { status: exchanged.status, cookie: Boolean(exchanged.cookie), body: exchanged.body };
    const id = exchanged.body?.installation_id;
    if (id && exchanged.cookie) {
      const api = '/cockpit/i/' + id + '/api';
      const who = await call(journey, api + '/v1/identity/whoami', { cookie: exchanged.cookie });
      const listed = await call(journey, api + '/v1/cockpit/installations', { cookie: exchanged.cookie });
      observed.desktop = { whoami: who.body?.id ?? null,
        installations: { status: listed.status, body: listed.body && { installations: installationsOf(listed).map(i => ({ id: i.id, kind: i.kind })) } } };
    }
    const mine = await call(journey, '/v1/cockpit/installations', { cookie: browserCookie });
    observed.browser = { installations: { status: mine.status,
      body: mine.body && { installations: installationsOf(mine).map(i => ({ id: i.id, kind: i.kind })) } } };
    observed.audit = itemsOf(await journey.ok('/v1/audit-log?limit=200', { key: reader }))
      .filter(e => /desktop_login\.completed|desktop_login_completed/.test(e.action ?? ''))
      .map(e => ({ action: e.action, actor_id: e.actor_id ?? e.actor?.id ?? null, resource_id: e.resource_id ?? e.resource?.id ?? null }));
    row.outcome_readback = `start HTTP ${started.status} to ${observed.start.path}; confirm page HTTP ${page.status}; decision HTTP ${decided.status} to ${observed.decision.target}; ` +
      `exchange HTTP ${exchanged.status} installation ${id ?? 'none'}; desktop session whoami ${observed.desktop?.whoami === ownerId ? 'the person' : observed.desktop?.whoami}; ` +
      `browser session lists it: ${installationsOf(observed.browser.installations).some(i => i.id === id)}; admin reader audit: ${observed.audit.filter(e => e.resource_id === id).length} completed sign-in.`;
    const expectation = flipped() ? 'refused' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
