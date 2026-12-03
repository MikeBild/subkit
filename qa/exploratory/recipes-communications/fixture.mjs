import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

const requests = [];
const messages = [];
const mail = [];
const reactions = [];
const reports = [];
const chat = [];
const rendered = [];
const templates = [
  { id: 'd-qa-confirmation', name: 'Registration confirmation', generation: 'dynamic' },
  { id: 'd-qa-waitlist', name: 'Waitlist notice', generation: 'dynamic' },
];
const seeded = { channel: 'C-QA-SOURCE', ts: '1700000000.000001', text: 'Synthetic source message' };
let current = 0;

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://fixture').pathname;
  const reply = (status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(value === undefined ? undefined : JSON.stringify(value));
  };
  if (req.method === 'GET' && path === '/count') return reply(200, { count: requests.length });
  if (req.method === 'GET' && path === '/state') return reply(200, { requests, messages, mail, reactions, reports, chat, rendered, seeded });
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body;
  try { body = raw ? JSON.parse(raw) : null; }
  catch { return reply(400, { error: 'fixture_invalid_json' }); }
  const entry = {
    route: path, method: req.method, body, at_ms: Math.round(performance.now()),
    json_content_type: Boolean(req.headers['content-type']?.startsWith('application/json')),
    headers: {
      content_type: req.headers['content-type'] ? '[redacted]' : null,
      authorization: req.headers.authorization ? '[redacted]' : null,
    },
  };
  requests.push(entry);
  const respond = (status, output) => {
    entry.status = status;
    entry.response = output === undefined ? null : structuredClone(output);
    return reply(status, output);
  };
  if (req.method === 'GET' && path === '/v1/spaces') {
    return respond(200, { spaces: [{ name: 'spaces/QA-OTHER' }, { name: 'spaces/QA-SELECTED' }] });
  }
  if (req.method === 'GET' && path === '/v3/templates') {
    const query = new URL(req.url, 'http://fixture').searchParams;
    entry.query = Object.fromEntries(query);
    if (query.get('generations') !== 'dynamic' || query.get('page_size') !== '50')
      return respond(400, { errors: [{ message: 'Expected first dynamic template page' }] });
    return respond(200, { result: templates });
  }
  if (req.method !== 'POST') return respond(404, { error: 'fixture_unknown_route' });
  if (path === '/api/chat.postMessage') {
    const row = { ...body, ts: '1700000001.' + String(++current).padStart(6, '0') };
    messages.push(row);
    return respond(200, { ok: true, channel: row.channel, ts: row.ts, message: row });
  }
  if (path === '/api/chat.update') {
    const row = messages.find(item => item.channel === body?.channel && item.ts === body?.ts);
    if (!row) return respond(400, { ok: false, error: 'message_not_found' });
    row.text = body.text;
    return respond(200, { ok: true, channel: row.channel, ts: row.ts, message: row });
  }
  if (path === '/api/reactions.add') {
    if (body?.channel !== seeded.channel || body?.timestamp !== seeded.ts) {
      return respond(400, { ok: false, error: 'message_not_found' });
    }
    reactions.push(body);
    return respond(200, { ok: true });
  }
  if (path === '/v1beta/properties/123456789:runReport') {
    if (body?.dimensions) {
      return respond(200, { rows: [
        { dimensionValues: [{ value: '/home' }], metricValues: [{ value: '31' }] },
        { dimensionValues: [{ value: '/pricing' }], metricValues: [{ value: '11' }] },
      ] });
    }
    return respond(200, {
      metricHeaders: ['sessions', 'screenPageViews', 'activeUsers'].map(name => ({ name })),
      rows: [{ metricValues: ['21', '42', '12'].map(value => ({ value })) }],
    });
  }
  if (path === '/gmail/v1/users/me/messages/send') {
    if (typeof body?.raw !== 'string') return respond(400, { error: 'missing_raw_mime' });
    const mime = Buffer.from(body.raw, 'base64url').toString('utf8');
    const message = { id: 'gmail-qa-' + (reports.length + 1), mime };
    reports.push(message);
    return respond(200, { id: message.id, threadId: 'gmail-thread-qa' });
  }
  if (path === '/v1/spaces/QA-SELECTED/messages') {
    const option = new URL(req.url, 'http://fixture').searchParams.get('messageReplyOption');
    if (option !== 'REPLY_MESSAGE_OR_FAIL' || body?.thread?.name !== 'spaces/QA-SELECTED/threads/QA-EXISTING') {
      return respond(400, { error: 'fixture_thread_required' });
    }
    const row = { name: 'spaces/QA-SELECTED/messages/QA-REPLY', ...body };
    chat.push(row);
    return respond(200, row);
  }
  if (path === '/v3/mail/send') {
    if (body?.template_id) {
      const chosen = templates.find(template => template.id === body.template_id);
      const personal = body.personalizations?.[0];
      if (!chosen || !personal || typeof personal.dynamic_template_data?.first_name !== 'string'
          || typeof personal.dynamic_template_data?.reference !== 'string')
        return respond(400, { errors: [{ message: 'Unknown template or invalid merge fields' }] });
      const { first_name: name, reference } = personal.dynamic_template_data;
      rendered.push({ template: chosen.id, to: personal.to, from: body.from,
        subject: chosen.name, text: `Hello ${name}, your reference is ${reference}.` });
    }
    mail.push(body);
    return respond(202);
  }
  if (path === '/v3/v3/mail/send') {
    return respond(404, { errors: [{ message: 'Unknown route' }] });
  }
  return respond(404, { error: 'fixture_unknown_route' });
}).listen(8081, '0.0.0.0');
