import { createServer } from 'node:http';

const table = { id: 'tblCurated', name: 'Curated', fields: [{ name: 'Status' }, { name: 'Owner' }] };
const records = [
  { id: 'recCuratedOne', fields: { Status: 'Pending', Owner: 'Ada' } },
  { id: 'recCuratedTwo', fields: { Status: 'Review', Owner: 'Bea' } },
];
const neighbor = [{ id: 'recAdjacent', fields: { Status: 'Adjacent', Owner: 'Cal' } }];
const sheets = { 'sheet-analyst-01': { Orders: [['id', 'status'], ['o-01', 'Pending']], Audit: [['keep']] } };
const calls = [];

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://fixture:8081');
  const send = (status, body) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (request.method === 'GET' && url.pathname === '/state') return send(200, { calls, records, neighbor, sheets });
  let raw = '';
  for await (const chunk of request) raw += chunk;
  let body;
  try { body = raw ? JSON.parse(raw) : null; } catch { return send(400, {}); }
  const call = { method: request.method, path: url.pathname, offset: url.searchParams.get('offset'), body };
  calls.push(call);
  const route = call.method + ' ' + call.path;
  if (route === 'GET /v0/meta/bases/appAnalyst01/tables') return send(200, { tables: [table, { id: 'tblAdjacent', name: 'Adjacent' }] });
  if (route === 'GET /v0/appAnalyst01/tblCurated') {
    if (!call.offset) return send(200, { records: [records[0]], offset: 'page-2' });
    if (call.offset === 'page-2') return send(200, { records: [records[1]] });
  }
  if (route === 'PATCH /v0/appAnalyst01/tblCurated/recCuratedOne' && body?.fields && typeof body.fields === 'object') {
    Object.assign(records[0].fields, body.fields);
    return send(200, records[0]);
  }
  if (route === 'GET /v4/spreadsheets/sheet-analyst-01') {
    return send(200, { spreadsheetId: 'sheet-analyst-01', sheets: [
      { properties: { sheetId: 101, title: 'Orders' } }, { properties: { sheetId: 202, title: 'Audit' } },
    ] });
  }
  if (route === 'POST /v4/spreadsheets/sheet-analyst-01/values/Orders!A:B:append' && Array.isArray(body?.values)) {
    sheets['sheet-analyst-01'].Orders.push(...body.values);
    return send(200, { spreadsheetId: 'sheet-analyst-01', updates: { updatedRows: body.values.length } });
  }
  send(404, { error: 'Unexpected synthetic request' });
}).listen(8081, '0.0.0.0');
