import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { events, filingPath, freshFiling, group } from './round-four.mjs';
import { providerResponse, roundThree } from './round-three.mjs';
const calls = [];
let filingRequests = 0;
const markdown = '# Prüfung 東京\n\n[Details](https://example.test/über?x=%26)\n';
const dns = {
  'qa-zone-munich': [{ id: 'record-de-1', type: 'TXT', name: 'xn--mnchen-3ya.example.test', content: 'Grüße 東京 + &?' }],
  'qa-zone-tokyo': [{ id: 'record-jp-1', type: 'TXT', name: 'tokyo.example.test', content: '東京' }],
};
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://fixture.invalid');
  const reply = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === '/state') return reply(200, { calls });
  const entry = { method: request.method, path: url.pathname, query: url.search,
    markdown: request.headers['x-respond-with'] === 'markdown',
    authenticated: request.headers.authorization === 'Bearer ' + process.env.QA_ZONE_TOKEN,
    at: new Date().toISOString() };
  calls.push(entry);
  const mode = process.env.QA_RECIPE_MODE;
  if (mode === 'filing-retry') {
    if (url.pathname !== filingPath || request.method !== 'GET' || !entry.markdown) {
      entry.status = 404;
      return reply(404, { code: 'unknown_filing' });
    }
    filingRequests++;
    entry.revision = filingRequests === 1 ? 1 : 2;
    entry.phase = 'entered';
    if (entry.revision === 1) {
      response.on('close', () => { entry.phase = 'closed_without_response'; });
      return;
    }
    entry.status = 200;
    entry.phase = 'responded';
    return response.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(freshFiling);
  }
  if (mode === 'cloudwatch-window') {
    // Accept only the synthetic key's credential scope and the expected service operation.
    const authorization = request.headers.authorization ?? '';
    const scope = authorization.match(/^AWS4-HMAC-SHA256\s+Credential=([^/]+)\/(\d{8})\/([^/]+)\/([^/]+)\/aws4_request,/);
    entry.signature = { present: Boolean(authorization), scope: Boolean(scope),
      expectedKey: scope?.[1] === 'engineqa', region: scope?.[3] ?? null, service: scope?.[4] ?? null,
      timestamp: Boolean(request.headers['x-amz-date']), date: Boolean(request.headers.date),
    };
    entry.signed = entry.signature.expectedKey && entry.signature.region === 'us-east-1' &&
      entry.signature.service === 'logs' && (entry.signature.timestamp || entry.signature.date);
    entry.target = request.headers['x-amz-target'] ?? null;
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    try { entry.input = JSON.parse(Buffer.concat(chunks).toString()); }
    catch { entry.status = 400; return reply(400, { __type: 'InvalidParameterException' }); }
    if (!entry.signed) {
      entry.status = 403;
      entry.providerCode = 'MissingAuthenticationTokenException';
      return reply(403, { __type: entry.providerCode });
    }
    if (request.method !== 'POST' || url.pathname !== '/' ||
        entry.target !== 'Logs_20140328.FilterLogEvents' || entry.input.logGroupName !== group ||
        !Number.isInteger(entry.input.startTime)) {
      entry.status = 400;
      return reply(400, { __type: 'InvalidParameterException' });
    }
    entry.status = 200;
    const matching = events.filter(event => event.timestamp >= entry.input.startTime &&
      event.message.includes(entry.input.filterPattern));
    entry.event_ids = matching.map(event => event.eventId);
    return reply(200, { events: matching, searchedLogStreams: [] });
  }
  if (process.env.QA_RECIPE_MODE === 'jina-markdown') {
    const valid = url.pathname === '/https://example.test/%C3%BCber/%E6%9D%B1%E4%BA%AC' &&
      url.search === '?q=a%2Bb%26c' && entry.markdown;
    entry.status = valid ? 200 : 404;
    if (!valid) return reply(404, { code: 'unknown_synthetic_page' });
    return response.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(markdown);
  }
  if (roundThree[mode]) {
    const result = providerResponse(mode, url);
    entry.status = !entry.authenticated ? 403 : result === null ? 404 : 200;
    entry.providerCode = entry.status === 403 ? 9109 : entry.status === 404 ? 7003 : null;
    if (entry.status !== 200) return reply(entry.status, { success: false, errors: [{ code: entry.providerCode }] });
    return reply(200, result);
  }
  const zone = /^\/client\/v4\/zones\/([^/]+)\/dns_records$/.exec(url.pathname)?.[1];
  entry.status = !entry.authenticated ? 403 : Object.hasOwn(dns, zone) ? 200 : 404;
  if (entry.status !== 200) return reply(entry.status, { success: false, errors: [{ code: entry.status === 403 ? 9109 : 7003 }] });
  return reply(200, { result: dns[zone], success: true, errors: [], messages: [],
    result_info: { count: 1, total_count: 1, total_pages: 1, page: 1, per_page: 100 } });
});
server.listen(Number(process.env.QA_FIXTURE_PORT ?? 8081), process.env.QA_FIXTURE_HOST ?? '0.0.0.0', () => {
  if (process.env.QA_FIXTURE_PORT_FILE) {
    writeFileSync(process.env.QA_FIXTURE_PORT_FILE, String(server.address().port) + '\n', { mode: 0o600 });
  }
});
