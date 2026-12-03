import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const fixture = process.argv[4];
const accepted = fixture === 'a' ? process.env.QA_PROBE_REFUSE : process.env.QA_PROBE_ACCEPT;
const refused = fixture === 'a' ? process.env.QA_PROBE_ACCEPT : process.env.QA_PROBE_REFUSE;
const marker = process.env.QA_CHAT_MARKER;
if (!accepted || !refused || accepted === refused || !marker) throw new Error('Missing disposable fixtures');
let sequence = 0;
const server = createServer(async (req, res) => {
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/responses'].includes(req.url)) {
    appendFileSync(process.argv[3], JSON.stringify({ purpose: 'unexpected-fixture-route', status: 404 }) + '\n');
    return json(404, { error: { message: 'Unknown local fixture route' } });
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const credential = req.headers.authorization === 'Bearer ' + accepted ? 'accepted-fixture'
    : req.headers.authorization === 'Bearer ' + refused ? 'refused-fixture' : 'unrecognized';
  const purpose = raw.includes(marker) ? 'owner-chat' : raw.includes('Reply with OK.') ? 'bootstrap-probe' : 'other';
  const text = purpose === 'owner-chat' ? 'Fixture ' + fixture.toUpperCase() + ' completed ' + marker : 'OK';
  const id = 'first-run-fixture-' + ++sequence;
  const status = credential === 'accepted-fixture' ? 200 : 401;
  appendFileSync(process.argv[3], JSON.stringify({
    id, purpose, credential, status, model: body.model, streaming: Boolean(body.stream),
    ...(status === 200 && purpose === 'owner-chat' ? { completion: text } : {}),
  }) + '\n');
  if (status !== 200) return json(status, { error: { type: 'invalid_request_error', code: 'invalid_api_key',
    message: 'Synthetic provider rejected this fixture credential' } });
  const metadata = { id, created: 1, model: body.model };
  const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
  if (!body.stream) return json(200, { ...metadata, object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage });
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const frame = (choices, extra) => res.write('data: ' + JSON.stringify({
    ...metadata, object: 'chat.completion.chunk', choices, ...extra,
  }) + '\n\n');
  frame([{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }]);
  frame([{ index: 0, delta: {}, finish_reason: 'stop' }]);
  frame([], { usage });
  res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[2], String(server.address().port)));
