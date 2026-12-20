// Scripted OpenAI-compatible model endpoint of the desktop-chat-blackbox suite. It records every
// request body the Engine sends (the tool palette and the messages a turn hands to the model) and
// answers with a short text, so a chat turn completes without a real model. A script (a function of
// the request body) may answer with tool calls instead: `{ tool_calls: [{ name, arguments }] }`.
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

export const MODEL = 'gpt-4.1-mini';

let calls = 0;

/** The OpenAI tool calls of a scripted answer (arguments serialized as JSON). */
function toolCalls(answer) {
  return (answer.tool_calls ?? []).map(call => ({ id: 'call_qa_' + ++calls, type: 'function',
    function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) } }));
}

function completion(answer) {
  const tool_calls = toolCalls(answer);
  const message = tool_calls.length ? { role: 'assistant', content: null, tool_calls } : { role: 'assistant', content: answer.content };
  return { id: 'chatcmpl_qa', object: 'chat.completion', created: 1, model: MODEL,
    choices: [{ index: 0, message, finish_reason: tool_calls.length ? 'tool_calls' : 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
}

function streamed(res, answer) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const base = { id: 'chatcmpl_qa', object: 'chat.completion.chunk', created: 1, model: MODEL };
  const emit = data => res.write('data: ' + JSON.stringify({ ...base, ...data }) + '\n\n');
  const tool_calls = toolCalls(answer);
  if (tool_calls.length)
    emit({ choices: [{ index: 0, delta: { role: 'assistant', content: null,
      tool_calls: tool_calls.map((call, index) => ({ index, ...call })) }, finish_reason: null }] });
  else emit({ choices: [{ index: 0, delta: { role: 'assistant', content: answer.content }, finish_reason: null }] });
  emit({ choices: [{ index: 0, delta: {}, finish_reason: tool_calls.length ? 'tool_calls' : 'stop' }] });
  emit({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  res.end('data: [DONE]\n\n');
}

/** Starts the endpoint on a free loopback port; every request body is appended to `record` (JSONL).
 * `reply` is a text, or a script `body => ({ content } | { tool_calls })` (null falls back to the text). */
export function startModel(record, reply = 'SubKit Desktop is not reachable right now.') {
  const fallback = typeof reply === 'string' ? reply : 'SubKit Desktop is not reachable right now.';
  const answerTo = body => (typeof reply === 'function' ? reply(body) : null) ?? { content: fallback };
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
    const answer = answerTo(body);
    return body.stream ? streamed(res, answer) : send(200, completion(answer));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () =>
    resolve({ url: 'http://127.0.0.1:' + server.address().port + '/v1', close: () => server.close() })));
}
