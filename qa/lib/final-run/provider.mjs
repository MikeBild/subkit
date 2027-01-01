// The local model server of the final-run journeys (UI-24): an OpenAI-compatible server on loopback whose turns
// are decided by author.mjs. SubKit has never checked it, so it is the "local unchecked model" of the journeys.
import { createServer } from 'node:http';
import { openAiChat, responsesChat } from '../../cockpit/qa14516-web-watcher/provider.mjs';
import { nextMove, turnOf } from './author.mjs';

export const MODEL = 'synthetic-local-model';

/** Starts the server. `plans` is read on every request, so a journey may add its plan later; `record` receives
 *  one entry per chat request: the request it recognized, the calls so far and the author's move. */
export async function startLocalModel({ plans, record = () => {} }) {
  const server = createServer(async (req, res) => {
    const path = (req.url ?? '').split('?')[0];
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const json = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (req.method === 'GET' && path === '/v1/models') return json(200, { object: 'list', data: [{ id: MODEL, object: 'model' }] });
    const wire = { '/v1/chat/completions': 'openai', '/v1/responses': 'responses' }[path];
    if (req.method !== 'POST' || !wire) return json(404, { error: { type: 'not_found_error', message: 'Unknown synthetic model route' } });
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(400, { error: { type: 'invalid_request_error', message: 'Invalid JSON' } }); }
    const turn = turnOf(body, wire, plans);
    const move = nextMove(turn, plans);
    const last = turn.calls.at(-1);
    record({ at: new Date().toISOString(), request: turn.request?.kind ?? null, plan: turn.request?.plan.slug ?? null, offered: turn.tools.length,
      called: turn.calls.map(call => call.name), last_result: last ? JSON.stringify(last.result ?? null).slice(0, 1500) : null, move: move.tool ?? null, text: move.text ?? null });
    const reply = wire === 'responses' ? responsesChat(move, body) : openAiChat(move, body);
    if (reply.json) return json(200, reply.json);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).end(reply.sse);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1',
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }) };
}
