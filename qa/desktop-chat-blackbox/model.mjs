// Scripted OpenAI-compatible model endpoint of the desktop-chat-blackbox suite. It records every
// request body the Engine sends (the tool palette and the messages a turn hands to the model) and
// answers with a short text, so a chat turn completes without a real model.
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

export const MODEL = 'gpt-4.1-mini';

function completion(text) {
  return { id: 'chatcmpl_qa', object: 'chat.completion', created: 1, model: MODEL,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
}

function streamed(res, text) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const base = { id: 'chatcmpl_qa', object: 'chat.completion.chunk', created: 1, model: MODEL };
  const emit = data => res.write('data: ' + JSON.stringify({ ...base, ...data }) + '\n\n');
  emit({ choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] });
  emit({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  emit({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  res.end('data: [DONE]\n\n');
}

/** Starts the endpoint on a free loopback port; every request body is appended to `record` (JSONL). */
export function startModel(record, reply = 'SubKit Desktop is not reachable right now.') {
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/v1/models')
      return send(200, { object: 'list', data: [{ id: MODEL, object: 'model', created: 0, owned_by: 'qa' }] });
    if (req.method !== 'POST' || path !== '/v1/chat/completions')
      return send(404, { error: { message: 'unsupported fixture route ' + path } });
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { error: { message: 'invalid JSON' } });
    }
    appendFileSync(record, JSON.stringify({ at: new Date().toISOString(), body }) + '\n');
    return body.stream ? streamed(res, reply) : send(200, completion(reply));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () =>
    resolve({ url: 'http://127.0.0.1:' + server.address().port + '/v1', close: () => server.close() })));
}
