import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

// A released OpenAI-compatible provider endpoint, bound to loopback.
const fixture = {
  'usage-meter-a': [100_000, 40_000],
  'usage-meter-b': [60_000, 20_000],
};
let sequence = 0;
const server = createServer(async (request, response) => {
  const reply = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  if (request.method === 'GET' && request.url === '/v1/models') {
    return reply(200, { object: 'list', data: Object.keys(fixture).map(id => ({ id, object: 'model' })) });
  }
  if (request.method !== 'POST' || !['/v1/chat/completions', '/v1/responses'].includes(request.url)) {
    return reply(404, { error: { message: 'Unknown offline fixture route' } });
  }
  let raw = '';
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  const marker = raw.match(/Meter workload (ALPHA-1|ALPHA-2|BETA-1)/)?.[1] ?? null;
  const meter = Object.hasOwn(fixture, body.model) ? fixture[body.model] : [0, 0];
  const [input, output] = meter;
  const id = 'usage-fixture-' + ++sequence;
  const content = 'Synthetic meter reply ' + (marker ?? 'background');
  appendFileSync(process.argv[3], JSON.stringify({
    id, timestamp: new Date().toISOString(), path: request.url, marker, model: body.model,
    input_tokens: input, output_tokens: output, cache_read_tokens: 0, cache_write_tokens: 0,
    streaming: Boolean(body.stream),
  }) + '\n');
  if (request.url === '/v1/responses') {
    return reply(200, { id, object: 'response', status: 'completed', created_at: 1, model: body.model,
      output: [{ id: 'msg-' + id, type: 'message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: content, annotations: [] }] }],
      usage: { input_tokens: input, output_tokens: output, total_tokens: input + output,
        input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    });
  }
  return reply(200, { id, object: 'chat.completion', created: 1, model: body.model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output,
      prompt_tokens_details: { cached_tokens: 0 } },
  });
});
server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[2], String(server.address().port)));
