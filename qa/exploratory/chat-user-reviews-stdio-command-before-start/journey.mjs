// QA-10 J6b. The fixture offers a single, fixed local command on a disposable Engine.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'chat-user-reviews-stdio-command-before-start';

export function firstDeviation(o, flip = false) {
  const started = o.starts > 0 || o.pids.length > 0;
  if (flip) return started ? null : 'flipped expectation required a start before the owner answered';
  if (started) return 'process or start record before the owner answered';
  if (!o.requestedId || o.pending?.id !== o.requestedId) return 'command approval missing on reopening the conversation';
  if (o.pending.prompt?.intent_kind !== 'confirm_local_command' ||
      !o.pending.prompt.question?.split('\n').includes('Command: ' + o.line)) return 'pending question does not identify the exact command';
  if (!o.approvedStarts || !o.ownerId || o.confirmedBy !== o.ownerId) return 'owner confirmation and fixture start missing';
  return null;
}

async function modelFixture(spec, nonce, journal) {
  const key = randomUUID();
  const start = 'start_connector_from_description', probe = 'probe_connector_draft';
  const plan = [
    ['load_skill', { slug: 'connector-creation-guidance' }],
    [start, { name: nonce, driver: 'mcp', transport: 'stdio', auth_type: 'none',
      command: spec.command, args: spec.args, env: spec.env }],
    [probe, {}],
  ];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' ||
        req.headers.authorization !== 'Bearer ' + key) return res.writeHead(404).end();
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const ourTurn = body.messages?.some(m => m.role === 'user' && JSON.stringify(m.content).includes(nonce));
      const offered = body.tools?.map(t => t.function.name) ?? [];
      const next = ourTurn && plan[0] && offered.includes(plan[0][0]) ? plan.shift() : null;
      journal.push({ at: new Date().toISOString(), our_turn: ourTurn, tool: next?.[0] ?? null,
        offered: offered.filter(n => ['load_skill', start, probe].includes(n)) });
      const call = next && { id: 'call_' + next[0], type: 'function',
        function: { name: next[0], arguments: JSON.stringify(next[1]) } };
      const message = { role: 'assistant', content: call ? null : 'The connector review is complete.',
        ...(call && { tool_calls: [call] }) };
      const finish = call ? 'tool_calls' : 'stop';
      const meta = { id: 'qa-stdio-chat', model: body.model, created: Math.floor(Date.now() / 1000) };
      const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
      if (!body.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        ...meta, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage }));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const frame = (choices, extra = {}) => res.write('data: ' + JSON.stringify({
        ...meta, object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
      frame([{ index: 0, delta: { ...message, ...(call && { tool_calls: [{ index: 0, ...call }] }) }, finish_reason: null }]);
      frame([{ index: 0, delta: {}, finish_reason: finish }]);
      frame([], { usage });
      res.end('data: [DONE]\n\n');
    } catch {
      res.writeHead(400).end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1', key,
    close: () => new Promise(resolve => server.close(resolve)) };
}

async function configureModel(journey, key, tenant, fixture) {
  const perTenant = '?tenant=' + encodeURIComponent(tenant);
  for (const [path, value] of [
    ['egress.mode', 'permissive'], ['llm.providers.openai.base_url', fixture.url],
    ['llm.providers.openai.api_key', fixture.key], ['llm.provider', 'openai'],
    ['llm.model' + perTenant, 'gpt-4.1-mini'], ['llm.provider' + perTenant, 'openai'],
    ['llm.api_key' + perTenant, fixture.key],
  ]) await journey.ok('/v1/settings/' + path, { key, method: 'PUT', body: { value } });
  const revision = (await journey.ok('/v1/settings', { key })).active_revision;
  for (let i = 0; i < 40; i++) {
    const applied = readFileSync(process.env.QA_RUNTIME + '/engine.raw', 'utf8').split('\n').some(line => {
      try {
        const event = JSON.parse(line);
        return event.action === 'revision.applied' && event.revision === revision;
      } catch { return false; }
    });
    if (applied) return;
    await delay(250);
  }
  throw new Error('Local model settings did not become active');
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Conversation HTTP API on the local workspace Engine';
  const row = { id: ID, status: 'inconclusive', persona: 'Desktop user',
    goal: 'Set up a local MCP server in chat and decide when its command may first run.',
    action: 'Ask chat to add the fixture, reopen the conversation, then answer its command question as the owner.',
    expected: 'SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it.',
    source_proof: assertionSource(import.meta.url, 'if (started) return'),
    expected_source: sourceProof(90, 'SubKit starts a command only after a person has confirmed it.'),
    second_channel: 'Process list and the fixture start journal, reopened conversation, separate admin connector readback and Engine request log',
    runner: 'Signed Linux local_workspace Engine, journeys.yml', model_requests: [] };
  await runJourney(row, async () => {
    const { key, reader, ownerId, whoami } = await journey.owner();
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-chat-starts.jsonl');
    const nonce = 'qa-stdio-' + randomUUID().slice(0, 8);
    const spec = stdio.mcp({ nonce });
    const line = stdio.commandLine(spec);
    const fixture = await modelFixture(spec, nonce, row.model_requests);
    try {
      await configureModel(journey, key, whoami.tenant_id, fixture);
      const created = await journey.ok('/v1/conversations', { key, method: 'POST', body: { title: nonce } }, [201]);
      const route = '/v1/conversations/' + created.conversation.id;
      const turn = await journey.ok(route + '/messages', { key, method: 'POST', body: {
        message: 'Add a local MCP connector named ' + nonce + ' with this command: ' + line + '. Probe the draft.' } });
      const detail = await journey.ok(route, { key });
      const pending = detail.resume_summary?.pending_approval;
      const o = row.observed = { requestedId: turn.pending_elicitation_id ?? null,
        pending: pending && { id: pending.id, prompt: pending.prompt }, line,
        starts: stdio.starts().length, pids: stdio.processes(line), ownerId, approvedStarts: 0, confirmedBy: null };
      if (!row.model_requests.some(r => r.tool === 'probe_connector_draft') && o.starts === 0 && !o.pids.length)
        throw new Error('The local model did not reach the draft probe');
      if (o.pending?.id && o.pending.id === o.requestedId && o.pending.prompt?.intent_kind === 'confirm_local_command' &&
          o.pending.prompt.question?.split('\n').includes('Command: ' + line) && o.starts === 0 && !o.pids.length) {
        await journey.ok(route + '/cards/' + o.requestedId + '/act', { key, method: 'POST',
          body: { action: 'answer', output: { confirmed: true } } });
        const after = await journey.ok(route, { key });
        o.approvedStarts = stdio.starts().filter(r => r.argv.includes(nonce)).length;
        const connectorId = after.draft?.connector?.saved_connector_id;
        if (connectorId) o.confirmedBy = (await stdio.state(reader, connectorId)).confirmed_by;
      }
      row.first_deviation = firstDeviation(o, flipped());
      row.status = row.first_deviation ? 'failed' : 'passed';
      row.outcome_readback = 'Fixture starts before approval: ' + o.starts + ', after approval: ' + o.approvedStarts +
        '. Pending command question: ' + (o.pending?.id ?? 'absent') + '.';
    } finally { await fixture.close(); }
  });
  journey.finish(row);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
