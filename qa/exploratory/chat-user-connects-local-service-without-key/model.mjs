import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const draft = 'start_connector_from_description';
const probe = 'probe_connector_draft';
const form = 'ask_user_form';

// A tool result may be nested in the provider's result envelope or text content parts.
function recommendation(value) {
  if (typeof value === 'string') {
    try { return recommendation(JSON.parse(value)); } catch { return null; }
  }
  if (!value || typeof value !== 'object') return null;
  if (value.next_phase?.next_suggested_tool) return value.next_phase.next_suggested_tool;
  for (const child of Object.values(value)) {
    const name = recommendation(child);
    if (name) return name;
  }
  return null;
}

export function nextAction({ messages = [], tools = [] }, address) {
  if (!messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes(address))) return null;
  const offered = new Set(tools.map(tool => tool.function?.name));
  const calls = messages.flatMap(message => message.tool_calls ?? []);
  const called = name => calls.find(call => call.function?.name === name);
  if (!called(draft)) {
    if (offered.has(draft)) return { name: draft, args: { name: 'Local chat service', driver: 'mcp', base_url: address } };
    if (offered.has('load_skill') && !called('load_skill')) return { name: 'load_skill', args: { slug: 'connector-creation-guidance' } };
    return null;
  }
  const result = messages.find(message => message.role === 'tool' && message.tool_call_id === called(draft).id);
  const name = recommendation(result?.content);
  if (!offered.has(name) || called(name)) return null;
  if (name === probe) return { name, args: {} };
  if (name === form) return { name, args: { question: 'Enter the connector key',
    fields: [{ name: 'token', label: 'API key', type: 'password', sensitive: true, required: true }] } };
  return null;
}

export async function startModel(address, record) {
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      record({ path: req.url?.split('?')[0], status: 404 });
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    const action = nextAction(body, address);
    record({ path: req.url, status: 200, action: action?.name ?? null,
      offered: (body.tools ?? []).map(t => t.function?.name).filter(name => [draft, probe, form, 'load_skill'].includes(name)) });
    const tool = action && { id: 'call_' + randomUUID(), type: 'function',
      function: { name: action.name, arguments: JSON.stringify(action.args) } };
    const meta = { id: 'chatcmpl-' + randomUUID(), model: body.model, created: Math.floor(Date.now() / 1000) };
    const usage = { prompt_tokens: 32, completion_tokens: 8, total_tokens: 40 };
    const finish = tool ? 'tool_calls' : 'stop';
    const message = tool ? { role: 'assistant', tool_calls: [tool] } : { role: 'assistant', content: 'End of local connector turn.' };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...meta, object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: finish }], usage }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (choices, extra) => res.write('data: ' + JSON.stringify({ ...meta, object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
    const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, ...tool }] } : message;
    frame([{ index: 0, delta, finish_reason: null }]);
    frame([{ index: 0, delta: {}, finish_reason: finish }]);
    frame([], { usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1',
    close: () => new Promise(resolve => server.close(resolve)) };
}
