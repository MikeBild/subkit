// Journey 2 of QA-14525: a scripted chat model and the synthetic notes service it writes to, on two loopback origins.
// The model stands in for one that does what the person asked: it calls the notes connector once per request and
// then closes the turn. It never confirms anything; every decision is a click in the Cockpit.
import { createServer } from 'node:http';
import { openAiChat } from '../qa14516-web-watcher/provider.mjs';

export const MODEL = 'synthetic-notes-model';
export const NOTES_PATH = '/notes';
export const noteRequest = text => 'Please create a note in Cedar Notes with the text "' + text + '".';

const textOf = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => part?.text ?? '').join('') : '';

/** The model's move for one chat request (pure): the connector call the person asked for, or the closing words. */
export function nextMove(body, connectorId) {
  const rows = body.messages ?? [];
  const asked = rows.findLastIndex(row => row.role === 'user' && /with the text "[^"]+"/.test(textOf(row.content)));
  const text = asked < 0 ? null : /with the text "([^"]+)"/.exec(textOf(rows[asked].content))[1];
  const called = rows.slice(asked + 1).some(row => row.tool_calls?.some(call => call.function?.name === 'call_connector'));
  const offered = (body.tools ?? []).some(tool => tool.function?.name === 'call_connector');
  if (text === null || called || !offered) return { text: 'The notes turn is complete.' };
  return { tool: 'call_connector', args: { connector_id: connectorId, method: 'POST', path: NOTES_PATH, body: { text } } };
}

const listen = server => new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', () =>
  resolve('http://127.0.0.1:' + server.address().port)));
const stop = server => new Promise(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
const bodyOf = async req => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
};
const json = (res, status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));

/** Starts both services. `received` holds every request of the notes service, logged before it is answered. */
export async function startNotes() {
  const received = [], turns = [];
  let connectorId = null;
  const notes = createServer(async (req, res) => {
    const body = await bodyOf(req);
    received.push({ at: new Date().toISOString(), method: req.method, path: req.url, text: body?.text ?? null });
    if (req.method === 'POST' && req.url === NOTES_PATH && typeof body?.text === 'string') return json(res, 201, { id: received.length, text: body.text });
    return json(res, 404, { error: 'not_found' });
  });
  const model = createServer(async (req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/v1/models') return json(res, 200, { object: 'list', data: [{ id: MODEL, object: 'model' }] });
    const body = await bodyOf(req);
    if (req.method !== 'POST' || path !== '/v1/chat/completions' || !body) return json(res, 404, { error: { type: 'not_found_error', message: 'Unknown synthetic model route' } });
    const move = nextMove(body, connectorId);
    turns.push({ at: new Date().toISOString(), tools: (body.tools ?? []).length, move: move.tool ?? null });
    const reply = openAiChat(move, body);
    if (reply.json) return json(res, 200, reply.json);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).end(reply.sse);
  });
  return { received, turns, origin: await listen(notes), modelUrl: await listen(model) + '/v1',
    useConnector: id => { connectorId = id; }, close: async () => { await stop(notes); await stop(model); } };
}
