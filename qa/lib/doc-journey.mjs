// Shared parts of journeys derived from a SubKit doc chapter (QA-15 onward): the chapter's URL at
// the pinned commit with `source_proof` and `doc_source`, a system account with its own key, and the
// pure row verdict (first deviating row), and a loopback model that plays fixed tool calls in a chat.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

/** The pinned product commit (from the pin file, never hard-coded). */
export const pinnedCommit = () =>
  JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url))).commit;

/** A chapter of `apps/engine/src/http/reference/` and one of its sections (slug). */
export function docChapter(chapter, section, lang = 'en') {
  const path = `apps/engine/src/http/reference/${chapter}.${lang}.md`;
  const url = line => `https://github.com/MikeBild/subkit/blob/${pinnedCommit()}/${path}#L${line}`;
  /** `source_proof` and `doc_source` of a result row for a cited line and its verbatim excerpt. */
  const cite = (line, excerpt) => ({
    source_proof: { path, line, url: url(line), section, excerpt },
    doc_source: { chapter, section, line, url: url(line) },
  });
  return { chapter, section, path, url, cite };
}

/** A system account of the workspace with its own API key (created with an admin's key). */
export async function systemAccount(journey, key, name) {
  const account = await journey.ok('/v1/identity/system-accounts', { key, method: 'POST', body: { name } }, [200, 201]);
  const issued = await journey.ok('/v1/identity/api-keys', { key, method: 'POST',
    body: { owner_kind: 'system_account', owner_id: account.id, name: name + ' key' } }, [201]);
  return { id: account.id, key: issued.plaintext_key };
}

/** The first row whose actual value differs from the expected one (deep, by JSON), or null. */
export const firstDeviation = rows =>
  rows.find(r => JSON.stringify(r.actual ?? null) !== JSON.stringify(r.expected ?? null)) ?? null;

/** The items of a list answer (`items`, or the array itself). */
export const itemsOf = body => Array.isArray(body) ? body : body?.items ?? [];

/** A local OpenAI-compatible model on 127.0.0.1 (no external account): on a chat turn whose user
 * message carries `nonce` it calls the next tool of `plan` (`[name, args]`) when the Engine offers that
 * tool, otherwise it answers with text. Every request is journaled (`our_turn`, `tool`). */
export async function loopbackModel(plan, nonce, journal = []) {
  const key = randomUUID();
  const queue = [...plan];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer ' + key)
      return res.writeHead(404).end();
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const ourTurn = body.messages?.some(m => m.role === 'user' && JSON.stringify(m.content).includes(nonce)) ?? false;
      const offered = body.tools?.map(t => t.function?.name) ?? [];
      const next = ourTurn && queue[0] && offered.includes(queue[0][0]) ? queue.shift() : null;
      journal.push({ at: new Date().toISOString(), our_turn: ourTurn, tool: next?.[0] ?? null });
      const call = next && { id: 'call_' + next[0], type: 'function', function: { name: next[0], arguments: JSON.stringify(next[1]) } };
      const message = { role: 'assistant', content: call ? null : 'Done.', ...(call && { tool_calls: [call] }) };
      const finish = call ? 'tool_calls' : 'stop';
      const meta = { id: 'qa-doc-chat', model: body.model, created: Math.floor(Date.now() / 1000) };
      const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
      if (!body.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        ...meta, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage }));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const frame = (choices, extra = {}) => res.write('data: ' + JSON.stringify({ ...meta, object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
      frame([{ index: 0, delta: { ...message, ...(call && { tool_calls: [{ index: 0, ...call }] }) }, finish_reason: null }]);
      frame([{ index: 0, delta: {}, finish_reason: finish }]);
      frame([], { usage });
      res.end('data: [DONE]\n\n');
    } catch {
      res.writeHead(400).end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1', key, close: () => new Promise(resolve => server.close(resolve)) };
}

/** Point the workspace's chat at the loopback model and wait until the Engine applied that settings revision. */
export async function useLoopbackModel(journey, key, tenant, model) {
  const perTenant = '?tenant=' + encodeURIComponent(tenant);
  for (const [path, value] of [
    ['egress.mode', 'permissive'], ['llm.providers.openai.base_url', model.url], ['llm.providers.openai.api_key', model.key],
    ['llm.provider', 'openai'], ['llm.model' + perTenant, 'gpt-4.1-mini'], ['llm.provider' + perTenant, 'openai'],
    ['llm.api_key' + perTenant, model.key],
  ]) await journey.ok('/v1/settings/' + path, { key, method: 'PUT', body: { value } });
  const revision = (await journey.ok('/v1/settings', { key })).active_revision;
  for (let i = 0; i < 40; i++) {
    const applied = readFileSync(process.env.QA_RUNTIME + '/engine.raw', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; } catch { return false; }
    });
    if (applied) return;
    await delay(250);
  }
  throw new Error('Loopback model settings did not become active');
}
