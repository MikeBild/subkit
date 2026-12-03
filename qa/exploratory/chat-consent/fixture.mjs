import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const [, , portFile, journal] = process.argv;
writeFileSync(journal, "");
const record = event => appendFileSync(journal, JSON.stringify(event) + '\n');
const notes = [];
let connectorId;
const server = createServer(async (req, res) => {
  const reply = (status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(value === undefined ? undefined : JSON.stringify(value));
  };
  const path = req.url;
  if (path === '/notes' && req.method === 'GET') {
    record({ kind: 'receiver', method: 'GET', path });
    return reply(200, { notes });
  }
  if (req.method !== 'POST') return reply(404);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (['/notes', '/records'].includes(path)) {
    if (typeof body.text !== 'string') return reply(422);
    const note = { id: notes.length + 1, text: body.text };
    notes.push(note);
    record({ kind: 'receiver', method: 'POST', path, note });
    return reply(201, note);
  }
  if (path === '/configure' && req.headers.authorization === 'Bearer ' + process.env.QA_FIXTURE_KEY) {
    connectorId = body.connectorId;
    return reply(200, {});
  }
  if (path !== '/v1/chat/completions') return reply(404);
  if (req.headers.authorization !== 'Bearer ' + process.env.QA_FIXTURE_KEY) return reply(401);
  const user = body.messages?.findLast(message => message.role === 'user');
  const prompt = JSON.stringify(user?.content) ?? '';
  const shift = prompt.match(/Cedar (?:fixed|variable) shift update (?:amber|blue|green|red)/)?.[0];
  const operation = shift?.includes('variable') ? '/records' : '/notes';
  const item = shift ? 'write' : prompt.includes('Cedar handoff note') ? 'write' : prompt.includes('list the Cedar notes') ? 'read' : null;
  const tools = body.tools?.map(tool => tool.function.name) ?? [];
  const invoked = body.messages?.flatMap(message => message.tool_calls?.map(call => call.function.name) ?? []) ?? [];
  const name = item && connectorId && tools.includes('call_connector') && !invoked.includes('call_connector')
    ? 'call_connector' : null;
  const args = { connector_id: connectorId, method: item === 'read' ? 'GET' : 'POST', path: operation,
    ...(item === 'write' && { body: { text: shift ?? 'Cedar handoff note' } }) };
  record({ kind: 'model', item, tool: name, invoked, connectorToolAvailable: tools.includes('call_connector') });
  const calls = name ? [{ id: 'call_' + item + '_' + name, type: 'function',
    function: { name, arguments: JSON.stringify(args) } }] : [];
  const meta = { id: 'candidate-model', created: 1, model: body.model };
  const finish = name ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
  if (!body.stream) return reply(200, { ...meta, object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: name ? null : 'Synthetic notes turn complete.',
      ...(name ? { tool_calls: calls } : {}) }, finish_reason: finish }], usage });
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const frame = (choices, extra) => res.write('data: ' + JSON.stringify({
    ...meta, object: 'chat.completion.chunk', choices, ...extra,
  }) + '\n\n');
  frame([{ index: 0, delta: { role: 'assistant', ...(name ? { tool_calls: [{ index: 0, ...calls[0] }] }
    : { content: 'Synthetic notes turn complete.' }) }, finish_reason: null }]);
  frame([{ index: 0, delta: {}, finish_reason: finish }]);
  frame([], { usage });
  res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1', () => writeFileSync(portFile, String(server.address().port)));
