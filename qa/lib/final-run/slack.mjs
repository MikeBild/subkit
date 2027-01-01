// A synthetic Slack for the final-run journeys (UI-24): the Web API the Engine's Chat SDK adapter talks to
// (SLACK_API_URL) and signed Events API requests to the Engine. It signs with the Engine's own Slack test
// helper, so a request passes the same signature check as one from Slack. Every Web API call is recorded.
import { createServer } from 'node:http';
import { slackHeaders } from '../../../apps/engine/src/test-helpers/chat/slack-signature.ts';

export const TEAM = 'TQAFINALRUN';
export const CHANNEL = 'CQAFINALRUN';
export const BOT = 'UQABOT';
export const EVENTS_PATH = '/v1/chat/slack/events';

/** The parameters of a Web API call; Slack clients send JSON or a form whose nested values are JSON. */
export function parametersOf(contentType, text) {
  if (String(contentType).includes('application/json')) { try { return JSON.parse(text); } catch { return {}; } }
  return Object.fromEntries([...new URLSearchParams(text)].map(([key, value]) => {
    try { return [key, /^[[{]/.test(value) ? JSON.parse(value) : value]; } catch { return [key, value]; }
  }));
}
/** The signed Events API request of a person who mentions the bot in a thread. */
export function mentionRequest({ secret, user, text, ts, thread }) {
  const event = { type: 'app_mention', user, text: '<@' + BOT + '> ' + text, channel: CHANNEL, ts, event_ts: ts, ...(thread ? { thread_ts: thread } : {}) };
  const body = JSON.stringify({ type: 'event_callback', team_id: TEAM, api_app_id: 'AQAFINALRUN', event_id: 'Ev' + ts.replace('.', ''),
    event_time: Number(ts.split('.')[0]), event });
  return { method: 'POST', headers: slackHeaders(secret, body, 'application/json'), body };
}

export async function startSlack({ port }) {
  const calls = [];
  let sequence = 0;
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const method = (req.url ?? '').split('?')[0].split('/').at(-1);
    const params = parametersOf(req.headers['content-type'], text);
    const ts = Math.floor(Date.now() / 1000) + '.' + String(100000 + ++sequence);
    calls.push({ at: new Date().toISOString(), method, channel: params.channel ?? null, thread: params.thread_ts ?? null,
      ts: params.ts ?? ts, text: params.text ?? params.markdown_text ?? null, blocks: params.blocks ?? null, name: params.name ?? null });
    const known = { 'auth.test': { user_id: BOT, bot_id: 'BQABOT', team_id: TEAM, user: 'subkit' },
      'users.info': { user: { id: params.user, name: 'qa-owner', real_name: 'QA Owner', profile: { display_name: 'QA Owner', real_name: 'QA Owner' } } },
      'conversations.info': { channel: { id: params.channel, name: 'qa-final-run' } }, 'conversations.replies': { messages: [], has_more: false } };
    res.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ ok: true, channel: params.channel ?? CHANNEL, ts: params.ts ?? ts, message: { ts: params.ts ?? ts, text: params.text ?? '' }, ...(known[method] ?? {}) }));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return { calls, url: 'http://127.0.0.1:' + server.address().port + '/api/',
    /** What the bot said in the channel: posted and edited messages, in order. */
    said: () => calls.filter(call => /^chat\.(?:post|update|appendStream|stopStream|startStream)/.test(call.method)),
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }) };
}
