// Local synthetic vendor API for the QA-12 retiring-endpoint journeys
// (features/QA-12-1331-attention-overview/spec.md). One HTTP server on 127.0.0.1 whose answer is
// chosen by the path, so every case is fixed by the journey before the run and nobody waits:
//   /sunset/<epoch-seconds>  200, `Deprecation: true`, `Sunset: <IMF-fixdate of that instant>`
//   /deprecated              200, `Deprecation: true`, no Sunset
//   /gone                    410 Gone
//   /missing                 404 Not Found (negative control)
//   /ok                      200 without deprecation headers
// Everything else is a 400. Each request lands in the fixture's own JSONL log with the headers the
// fixture sent: the independent receiver of the journey.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';

export const DAY_MS = 24 * 60 * 60 * 1000;

export const wholeSecond = ms => Math.floor(ms / 1000) * 1000;

export const httpDate = ms => new Date(ms).toUTCString();

export const sunsetPath = ms => `/sunset/${Math.floor(ms / 1000)}`;

const BODY = { items: [{ id: 'synthetic-1' }] };

// Pure answer of the vendor to one request path.
export function vendorAnswer(path) {
  const pathname = String(path).split('?')[0];
  const sunset = /^\/sunset\/(\d+)$/.exec(pathname);
  if (sunset) return { case: 'sunset', status: 200, headers: { deprecation: 'true', sunset: httpDate(Number(sunset[1]) * 1000) }, body: BODY };
  switch (pathname) {
    case '/deprecated': return { case: 'deprecated', status: 200, headers: { deprecation: 'true' }, body: BODY };
    case '/gone': return { case: 'gone', status: 410, headers: {}, body: { error: 'gone' } };
    case '/missing': return { case: 'missing', status: 404, headers: {}, body: { error: 'not_found' } };
    case '/ok': return { case: 'ok', status: 200, headers: {}, body: BODY };
    default: return { case: 'unknown', status: 400, headers: {}, body: { error: 'unknown_path' } };
  }
}

// The Cockpit's date for a deadline (formatDate of apps/cockpit/src/lib/i18n at the pinned commit):
// English "Mar 10, 2028" (overview.ts#L303 example in the spec), German TT.MM.JJJJ (spec AC-1).
// The journey runs the browser in UTC, so the date is the UTC calendar day.
export function cockpitDate(language, iso) {
  const options = language === 'de'
    ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' };
  return new Intl.DateTimeFormat(language === 'de' ? 'de-DE' : 'en-US', options).format(new Date(iso));
}

export async function startRetiringVendor({ port, log, host = '127.0.0.1' }) {
  const server = createServer((req, res) => {
    const answer = vendorAnswer(req.url);
    appendFileSync(log, JSON.stringify({ ts: new Date().toISOString(), method: req.method, path: req.url,
      host: req.headers.host ?? null, case: answer.case, status: answer.status, sent: answer.headers }) + '\n');
    res.writeHead(answer.status, { connection: 'close', 'content-type': 'application/json', ...answer.headers });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}
