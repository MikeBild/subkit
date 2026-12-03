import { createServer } from 'node:http';

const issue = (number, state, title) => ({ number, state, title });
const initial = [issue(11, 'open', 'Inbox rendering'), issue(12, 'closed', 'Old fix')];
let issues = structuredClone(initial);
let calls = [];
const jira = [
  { id: '3001', key: 'OPS-1', assignee: 'qa-member', category: 'To Do',
    fields: { summary: 'Investigate queue', status: { name: 'Offen' }, updated: '2026-11-22' } },
  { id: '3002', key: 'OPS-2', assignee: 'qa-member', category: 'To Do',
    fields: { summary: 'Review thresholds', status: { name: 'Offen' }, updated: '2026-11-21' } },
  { id: '3003', key: 'OPS-3', assignee: 'qa-member', category: 'Done',
    fields: { summary: 'Closed work', status: { name: 'Erledigt' }, updated: '2026-11-23' } },
  { id: '3004', key: 'OPS-4', assignee: 'other-synthetic-member', category: 'To Do',
    fields: { summary: 'Other member work', status: { name: 'Offen' }, updated: '2026-11-23' } },
];
const pulls = [{ number: 81, title: 'Improve status' }];
const releases = [{ id: 91, tag_name: 'v0.1.0' }];
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fixture');
  const path = url.pathname;
  let item;
  function reply(data, status = 200) {
    if (item) item.response_status = status;
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  }
  if (path === '/_state' && req.method === 'GET') return reply({ issues, jira, pulls, releases, calls });
  if (path === '/_reset' && req.method === 'POST') {
    issues = structuredClone(initial);
    calls = [];
    return reply({ ok: true });
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body = null;
  if (raw) {
    try { body = JSON.parse(raw); } catch { return reply({ error: 'invalid_json' }, 400); }
  }
  const q = Object.fromEntries(url.searchParams);
  item = { method: req.method, path, query: q, body, headers: {
    authorization: req.headers.authorization ? '[redacted]' : 'absent',
    'content-type': req.headers['content-type'] ? '[redacted]' : 'absent',
  } };
  calls.push(item);
  if (path === '/repos/acme/widget/issues' && req.method === 'GET') {
    return reply(issues.filter(row => !q.state || row.state === q.state));
  }
  if (path === '/repos/acme/widget/issues' && req.method === 'POST' && typeof body?.title === 'string') {
    const stored = { ...issue(73 + issues.length, 'open', body.title), body: body.body };
    issues.push(stored);
    return reply(stored, 201);
  }
  if (path === '/repos/acme/widget/pulls' && req.method === 'GET') return reply(pulls);
  if (path === '/repos/acme/widget/releases' && req.method === 'GET') return reply(releases);
  if (path === '/jira/search/jql' && req.method === 'GET') {
    if (q.jql !== 'assignee = currentUser() AND statusCategory != "Done" ORDER BY updated DESC') {
      return reply({ error: 'unexpected_jql' }, 422);
    }
    if (q.nextPageToken && q.nextPageToken !== 'page-two') return reply({ error: 'unexpected_cursor' }, 422);
    const selected = jira.filter(row => row.assignee === 'qa-member' && row.category !== 'Done')
      .sort((a, b) => b.fields.updated.localeCompare(a.fields.updated))
      .map(({ id, key, fields }) => ({ id, key, fields }));
    return reply(q.nextPageToken ? { issues: selected.slice(1) }
      : { issues: selected.slice(0, 1), nextPageToken: 'page-two' });
  }
  return reply({ error: 'unexpected_route' }, 404);
}).listen(8081, '0.0.0.0');
