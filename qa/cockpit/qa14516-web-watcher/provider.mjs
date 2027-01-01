// QA-14516 part 2: a synthetic offline AI provider on loopback that offers web search, in the wire format of
// OpenAI (Chat Completions or Responses for the chat, Responses with the web_search tool for the web_search step) or
// Anthropic (Messages, with the web_search_20250305 server tool for the web_search step). The chat turns are
// decided by author.mjs; a web search answers the journey's synthetic listings as JSON with URL citations,
// exactly the shapes the Engine parses (apps/engine/src/execution/core/web-search.ts). Nothing leaves the host.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { nextMove, transcriptOf } from './author.mjs';

/** The web search answer: the listings as the JSON the step's output_schema asks for, one citation each. */
export function searchReply(wire, listings, model) {
  const text = JSON.stringify(listings);
  const usage = { input_tokens: 120, output_tokens: 80 };
  if (wire === 'openai') return { id: 'resp_' + randomUUID(), object: 'response', model, status: 'completed', usage,
    output: [
      { type: 'web_search_call', id: 'ws_' + randomUUID(), status: 'completed' },
      { type: 'message', id: 'msg_' + randomUUID(), role: 'assistant', status: 'completed', content: [{ type: 'output_text', text,
        annotations: listings.map(hit => ({ type: 'url_citation', url: hit.url, title: hit.title, start_index: 0, end_index: 0 })) }] },
    ] };
  return { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', model, stop_reason: 'end_turn',
    usage: { ...usage, server_tool_use: { web_search_requests: 1 } },
    content: [
      { type: 'server_tool_use', id: 'srvtoolu_' + randomUUID(), name: 'web_search', input: { query: 'synthetic' } },
      { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_synthetic', content: listings.map(hit => ({ type: 'web_search_result', url: hit.url, title: hit.title, encrypted_content: 'synthetic' })) },
      { type: 'text', text, citations: listings.map(hit => ({ type: 'web_search_result_location', url: hit.url, title: hit.title, cited_text: hit.title, encrypted_index: 'synthetic' })) },
    ] };
}

/** Whether a request is the web_search step rather than a chat turn. */
export const isWebSearch = (wire, body) => wire === 'openai'
  ? (body.tools ?? []).some(tool => tool?.type === 'web_search' || tool?.type === 'web_search_preview')
  : (body.tools ?? []).some(tool => typeof tool?.type === 'string' && tool.type.startsWith('web_search_'));

/** OpenAI Chat Completions frames for one move (a tool call or a text). */
export function openAiChat(move, body) {
  const meta = { id: 'chatcmpl-' + randomUUID(), model: body.model, created: Math.floor(Date.now() / 1000) };
  const usage = { prompt_tokens: 64, completion_tokens: 16, total_tokens: 80 };
  const tool = move.tool && { id: 'call_' + randomUUID(), type: 'function', function: { name: move.tool, arguments: JSON.stringify(move.args) } };
  const finish = tool ? 'tool_calls' : 'stop';
  const message = tool ? { role: 'assistant', content: null, tool_calls: [tool] } : { role: 'assistant', content: move.text };
  if (!body.stream) return { json: { ...meta, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage } };
  const frame = (choices, extra) => 'data: ' + JSON.stringify({ ...meta, object: 'chat.completion.chunk', choices, ...extra }) + '\n\n';
  const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, ...tool }] } : { role: 'assistant', content: move.text };
  return { sse: frame([{ index: 0, delta, finish_reason: null }]) + frame([{ index: 0, delta: {}, finish_reason: finish }]) + frame([], { usage }) + 'data: [DONE]\n\n' };
}

/** OpenAI Responses body or event stream for one move (the chat of an OpenAI AI connection). */
export function responsesChat(move, body) {
  const id = 'resp_' + randomUUID();
  const created_at = Math.floor(Date.now() / 1000);
  const item = move.tool
    ? { type: 'function_call', id: 'fc_' + randomUUID(), call_id: 'call_' + randomUUID(), name: move.tool, arguments: JSON.stringify(move.args), status: 'completed' }
    : { type: 'message', id: 'msg_' + randomUUID(), role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: move.text, annotations: [] }] };
  const usage = { input_tokens: 64, input_tokens_details: { cached_tokens: 0 }, output_tokens: 16, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 80 };
  const response = { id, object: 'response', created_at, model: body.model, status: 'completed', output: [item], usage, incomplete_details: null, error: null };
  if (!body.stream) return { json: response };
  let sequence = 0;
  const event = data => 'event: ' + data.type + '\ndata: ' + JSON.stringify({ ...data, sequence_number: sequence++ }) + '\n\n';
  const started = move.tool ? { ...item, arguments: '', status: 'in_progress' } : { ...item, status: 'in_progress', content: [] };
  const middle = move.tool
    ? [event({ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: item.arguments }),
      event({ type: 'response.function_call_arguments.done', item_id: item.id, output_index: 0, arguments: item.arguments })]
    : [event({ type: 'response.content_part.added', item_id: item.id, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } }),
      event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: move.text, logprobs: [] }),
      event({ type: 'response.output_text.done', item_id: item.id, output_index: 0, content_index: 0, text: move.text, logprobs: [] }),
      event({ type: 'response.content_part.done', item_id: item.id, output_index: 0, content_index: 0, part: item.content[0] })];
  return { sse: event({ type: 'response.created', response: { ...response, status: 'in_progress', output: [], usage: null } })
    + event({ type: 'response.in_progress', response: { ...response, status: 'in_progress', output: [], usage: null } })
    + event({ type: 'response.output_item.added', output_index: 0, item: started })
    + middle.join('')
    + event({ type: 'response.output_item.done', output_index: 0, item })
    + event({ type: 'response.completed', response }) };
}

/** Anthropic Messages body or event stream for one move. */
export function anthropicChat(move, body) {
  const id = 'msg_' + randomUUID();
  const block = move.tool ? { type: 'tool_use', id: 'toolu_' + randomUUID(), name: move.tool, input: move.args } : { type: 'text', text: move.text };
  const stop = move.tool ? 'tool_use' : 'end_turn';
  const usage = { input_tokens: 64, output_tokens: 16 };
  if (!body.stream) return { json: { id, type: 'message', role: 'assistant', model: body.model, content: [block], stop_reason: stop, stop_sequence: null, usage } };
  const event = (name, data) => 'event: ' + name + '\ndata: ' + JSON.stringify({ type: name, ...data }) + '\n\n';
  const start = move.tool ? { type: 'tool_use', id: block.id, name: block.name, input: {} } : { type: 'text', text: '' };
  const delta = move.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(move.args) } : { type: 'text_delta', text: move.text };
  return { sse: event('message_start', { message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 64, output_tokens: 1 } } })
    + event('content_block_start', { index: 0, content_block: start })
    + event('content_block_delta', { index: 0, delta })
    + event('content_block_stop', { index: 0 })
    + event('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 16 } })
    + event('message_stop', {}) };
}

/** Starts the provider. `listings` the web search hits; `solution` the web-watcher solution for the author;
 *  `port` its loopback port (default: a free one); `record` receives one entry per request (purpose, the author's move, the tools it saw). */
export async function startProvider({ wire, listings, solution, record, port = 0 }) {
  const key = 'synthetic-offline-' + randomUUID();
  const server = createServer(async (req, res) => {
    const path = (req.url ?? '').split('?')[0];
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const json = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const credential = wire === 'openai' ? req.headers.authorization === 'Bearer ' + key : req.headers['x-api-key'] === key;
    const route = wire === 'openai' ? ['/v1/chat/completions', '/v1/responses'] : ['/v1/messages'];
    if (req.method === 'GET' && path === '/v1/models') {
      record({ purpose: 'models', status: credential ? 200 : 401 });
      return credential ? json(200, { object: 'list', data: [{ id: wire === 'openai' ? 'gpt-4.1-mini' : 'claude-sonnet-4-6', object: 'model', type: 'model' }] })
        : json(401, { error: { type: 'authentication_error', message: 'Synthetic provider rejected the credential' } });
    }
    if (req.method !== 'POST' || !route.includes(path)) {
      record({ purpose: 'unknown-route', method: req.method, path, status: 404 });
      return json(404, { error: { type: 'not_found_error', message: 'Unknown synthetic provider route' } });
    }
    if (!credential) {
      record({ purpose: 'rejected', path, status: 401 });
      return json(401, { error: { type: 'authentication_error', message: 'Synthetic provider rejected the credential' } });
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(400, { error: { type: 'invalid_request_error', message: 'Invalid JSON' } }); }
    if (isWebSearch(wire, body)) {
      record({ purpose: 'web_search', path, status: 200, model: body.model, query: body.input ?? body.messages?.[0]?.content ?? null, hits: listings.length });
      return json(200, searchReply(wire, listings, body.model));
    }
    const format = path === '/v1/responses' ? 'responses' : wire;
    const transcript = transcriptOf(body, format);
    const move = nextMove(transcript, solution);
    record({ purpose: 'chat', path, status: 200, model: body.model, stream: Boolean(body.stream), users: transcript.users.length,
      tools: transcript.tools.length, guidance: transcript.system.includes('web-watcher-to-email'),
      authoring: transcript.tools.filter(name => /workflow|draft|ask_user|validate/.test(name)), called: transcript.calls.map(call => call.name),
      lastResult: transcript.calls.length ? JSON.stringify(transcript.results.get(transcript.calls.at(-1).id) ?? null).slice(0, 600) : null, move: move.tool ?? null, text: move.text ?? null });
    const reply = format === 'responses' ? responsesChat(move, body) : format === 'openai' ? openAiChat(move, body) : anthropicChat(move, body);
    if (reply.json) return json(200, reply.json);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).end(reply.sse);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return { key, url: 'http://127.0.0.1:' + server.address().port + '/v1', close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
