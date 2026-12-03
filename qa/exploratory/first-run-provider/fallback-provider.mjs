import { dirname } from 'node:path';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';

const [portFile, journal, fixture] = process.argv.slice(2);
const primary = fixture === 'a';
let sequence = 0;
const server = createServer(async (req, res) => {
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const endpoint = primary ? '/v1/messages' : '/v1/chat/completions';
  if (req.method !== 'POST' || req.url !== endpoint) return json(404, {});
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const messages = body.messages ?? [];
  const last = JSON.stringify(messages.filter(message => message.role === 'user').at(-1) ?? {});
  const order = last.match(/QA-ROUND-(101|102|103)/)?.[1];
  const status = primary && existsSync(dirname(portFile) + '/primary-offline') ? 503 : 200;
  const text = order
    ? 'Order ' + order + ': ' + (primary ? 'North stockroom, 14 cartons.' : 'South stockroom, 27 cartons.')
    : 'OK';
  const id = fixture + '-request-' + ++sequence;
  appendFileSync(journal, JSON.stringify({ at: new Date().toISOString(), id, order, status,
    streaming: Boolean(body.stream), model: body.model, ...(status === 200 && order ? { text } : {}) }) + '\n');
  if (status !== 200) return json(status, { type: 'error', error: {
    type: 'api_error', message: 'Synthetic primary is temporarily unavailable',
  } });
  if (primary) {
    const message = { id, type: 'message', role: 'assistant', content: [], model: body.model,
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 } };
    const block = { type: 'text', text };
    if (!body.stream) return json(200, { ...message, content: [block], stop_reason: 'end_turn',
      usage: { input_tokens: 20, output_tokens: 10 } });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const frame = (type, data) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n');
    frame('message_start', { message });
    frame('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    frame('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
    frame('content_block_stop', { index: 0 });
    frame('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } });
    frame('message_stop', {});
    return res.end();
  }
  const meta = { id, created: 1, model: body.model };
  const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
  if (!body.stream) return json(200, { ...meta, object: 'chat.completion', usage,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] });
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const frame = (choices, extra) => res.write('data: ' + JSON.stringify({
    ...meta, object: 'chat.completion.chunk', choices, ...extra,
  }) + '\n\n');
  frame([{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }]);
  frame([{ index: 0, delta: {}, finish_reason: 'stop' }]);
  frame([], { usage });
  res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1', () => writeFileSync(portFile, String(server.address().port)));
