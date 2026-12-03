import { createServer } from 'node:http';

const boundary = process.env.QA_ZONE_BOUNDARY === 'true';
const zones = boundary ? [
  ...Array.from({ length: 51 }, (_, i) => ({ id: 'qa-zone-' + (i + 1), name: 'zone-' + (i + 1) + '.example.test' })),
  { id: 'qa-excluded', name: 'private.example.test' },
] : [
  { id: 'qa-visible-1', name: 'north.example.test' },
  { id: 'qa-visible-2', name: 'south.example.test' },
  { id: 'qa-excluded', name: 'private.example.test' },
];
const calls = [];

createServer((request, response) => {
  const url = new URL(request.url, 'http://fixture.invalid');
  const reply = (status, value) => response.writeHead(status, {
    'content-type': 'application/json',
  }).end(JSON.stringify(value));
  if (url.pathname === '/state') return reply(200, { calls, zones });
  const authenticated = request.headers.authorization === 'Bearer ' + process.env.QA_ZONE_TOKEN;
  const validRoute = request.method === 'GET' && url.pathname === '/client/v4/zones';
  const status = !authenticated ? 403 : validRoute ? 200 : 404;
  calls.push({ status, provider_code: status === 403 ? 9109 : null, method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
    authenticated, at: new Date().toISOString() });
  if (!authenticated) return reply(403, { success: false, errors: [{ code: 9109, message: 'Unauthorized' }] });
  if (!validRoute) return reply(404, { success: false });
  const visible = zones.slice(0, -1);
  const page = Number(url.searchParams.get('page') ?? 1);
  const result = visible.slice((page - 1) * 50, page * 50);
  return reply(200, { success: true, errors: [], messages: [], result,
    result_info: { total_count: visible.length, total_pages: Math.ceil(visible.length / 50),
      count: result.length, page, per_page: 50 },
  });
}).listen(8081, '0.0.0.0');
