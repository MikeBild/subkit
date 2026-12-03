import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const [, , portFile, journal] = process.argv;
const record = event => appendFileSync(journal, JSON.stringify(event) + '\n');
const server = createServer(async (req, res) => {
  const reply = (status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(value === undefined ? undefined : JSON.stringify(value));
  };
  const path = req.url;
  if (req.method === 'GET' && /^\/mcp-(cedar|birch|maple|willow|pine)$/.test(path)) return reply(405);
  if (req.method !== 'POST') return reply(404);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (/^\/mcp-(cedar|birch|maple|willow|pine)$/.test(path)) {
    record({ kind: 'mcp', path, method: body.method });
    if (body.id === undefined) return reply(202);
    const result = body.method === 'initialize' ? { protocolVersion: body.params.protocolVersion,
      capabilities: { tools: {} }, serverInfo: { name: path.slice(1), version: '1.0.0' } }
      : body.method === 'tools/list' ? { tools: [{ name: path.slice(5) + '_inventory',
        description: 'Read the synthetic warehouse inventory count',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false } }] } : {};
    return reply(200, { jsonrpc: '2.0', id: body.id, result });
  }
  if (path !== '/v1/chat/completions') return reply(404);
  if (req.headers.authorization !== 'Bearer ' + process.env.QA_FIXTURE_KEY) return reply(401);
  const messages = body.messages ?? [];
  const lastUser = messages.findLastIndex(message => message.role === 'user');
  const text = JSON.stringify(messages[lastUser]?.content) ?? '';
  const item = text.match(/QA-(?:CANDIDATE|REPROBE)-(CEDAR|BIRCH|MAPLE|WILLOW|PINE)/)?.[1]?.toLowerCase();
  const skill = text.match(/QA-LOAD-SKILL ([a-f0-9-]{36})/)?.[1];
  const tools = body.tools?.map(tool => tool.function.name) ?? [];
  const invoked = messages.slice(lastUser + 1).flatMap(message =>
    message.tool_calls?.map(call => call.function.name) ?? []);
  const start = 'start_connector_from_description';
  const probe = 'probe_connector_draft';
  const load = 'load_skill';
  const name = skill && tools.includes(load) && !invoked.includes(load) ? load
    : item && !text.includes('QA-REPROBE-') && tools.includes(start) && !invoked.includes(start) ? start
    : item && tools.includes(probe) && !invoked.includes(probe) ? probe : null;
  const args = name === start ? { name: 'Warehouse ' + item, description: 'Read synthetic warehouse inventory',
    driver: 'mcp', environment: 'dev', base_url: 'http://127.0.0.1:' + server.address().port + '/mcp-' + item,
    auth_type: 'none' } : name === load ? {slug:skill} : {};
  record({ kind: 'model', item: item ?? null, tool: name, invoked, streaming: Boolean(body.stream) });
  const calls = name ? [{ id: 'call_' + item + '_' + name, type: 'function',
    function: { name, arguments: JSON.stringify(args) } }] : [];
  const meta = { id: 'candidate-model', created: 1, model: body.model };
  const finish = name ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
  if (!body.stream) return reply(200, { ...meta, object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: name ? null : 'Synthetic connector authoring step complete.',
      ...(name ? { tool_calls: calls } : {}) }, finish_reason: finish }], usage });
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const frame = (choices, extra) => res.write('data: ' + JSON.stringify({
    ...meta, object: 'chat.completion.chunk', choices, ...extra,
  }) + '\n\n');
  frame([{ index: 0, delta: { role: 'assistant', ...(name ? { tool_calls: [{ index: 0, ...calls[0] }] }
    : { content: 'Synthetic connector authoring step complete.' }) }, finish_reason: null }]);
  frame([{ index: 0, delta: {}, finish_reason: finish }]);
  frame([], { usage });
  res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1', () => writeFileSync(portFile, String(server.address().port)));
