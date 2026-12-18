import {appendFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';

const model = 'gpt-4.1-mini';
const result = JSON.stringify({summary: 'synthetic priced result'});
let calls = 0;
const record = value => appendFileSync('provider-events', value + '\n');
const server = createServer(async (req, res) => {
  const send = (status, data) => {
    if (status !== 200) record(({404: 'unsupported', 400: 'invalid', 413: 'oversize'})[status] ?? 'other');
    res.writeHead(status, {'content-type': 'application/json'});
    res.end(JSON.stringify(data));
  };
  if (req.method === 'GET' && req.url === '/v1/models') {
    return send(200, {object: 'list', data: [{id: model, object: 'model', created: 0, owned_by: 'qa'}]});
  }
  if (req.method !== 'POST' || !['/v1/responses', '/v1/chat/completions'].includes(req.url))
    return send(404, {code: 'unsupported_fixture_route'});
  let body;
  try {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 131072) return send(413, {code: 'oversize'});
    }
    body = JSON.parse(raw);
  } catch {
    return send(400, {code: 'invalid_json'});
  }
  const messages = body?.input ?? body?.messages;
  const content = Array.isArray(messages) && messages.length === 1 && messages[0]?.role === 'user'
    ? messages[0].content : undefined;
  const prompt = Array.isArray(content) && content.length === 1 ? content[0]?.text : content;
  const probe = prompt === 'Reply with OK.';
  const marked = JSON.stringify(messages ?? '').includes('monthly-spend-marker');
  record(body?.model !== model ? 'different_model' : body.stream ? 'stream' : probe ? 'probe'
    : !marked ? 'missing_marker'
    : req.url === '/v1/responses' ? 'responses' : 'chat');
  if (body?.model === model && body.stream === true && probe && req.url === '/v1/chat/completions') {
    res.writeHead(200, {'content-type': 'text/event-stream'});
    const chunk = {id: 'chatcmpl_probe', object: 'chat.completion.chunk', created: 1, model};
    const emit = data => res.write('data: ' + JSON.stringify({...chunk, ...data}) + '\n\n');
    emit({choices: [{index: 0, delta: {role: 'assistant', content: 'OK'}, finish_reason: null}]});
    emit({choices: [{index: 0, delta: {}, finish_reason: 'stop'}]});
    emit({choices: [], usage: {prompt_tokens: 0, completion_tokens: 0, total_tokens: 0}});
    return res.end('data: [DONE]\n\n');
  }
  if (body?.model !== model || body.stream || (!probe && !marked))
    return send(400, {code: 'unexpected_model_request'});
  const text = probe ? 'OK' : result;
  const tokens = probe ? 1 : 1000000;
  const ordinal = probe ? 0 : ++calls;
  if (!probe) appendFileSync('model-calls', ordinal + '\n');
  if (ordinal > 3) return send(429, {code: 'synthetic_invocation_bound'});
  if (req.url === '/v1/responses') {
    return send(200, {
      id: 'resp_' + ordinal, object: 'response', created_at: 1, status: 'completed', model,
      output: [{type: 'message', id: 'msg_' + ordinal, role: 'assistant', status: 'completed',
        content: [{type: 'output_text', text, annotations: []}]}],
      usage: {input_tokens: 0, output_tokens: tokens, total_tokens: tokens,
        input_tokens_details: {cached_tokens: 0}, output_tokens_details: {reasoning_tokens: 0}},
    });
  }
  return send(200, {
    id: 'chatcmpl_' + ordinal, object: 'chat.completion', created: 1, model,
    choices: [{index: 0, message: {role: 'assistant', content: text}, finish_reason: 'stop'}],
    usage: {prompt_tokens: 0, completion_tokens: tokens, total_tokens: tokens},
  });
});
writeFileSync('model-calls', '');
writeFileSync('provider-events', '');
server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[2], String(server.address().port)));
