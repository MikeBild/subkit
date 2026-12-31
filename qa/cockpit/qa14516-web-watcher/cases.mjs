// QA-14516 part 2: the pure verdicts of the web-watcher journeys. journey.mjs collects the observations (Cockpit
// chat in Chromium, HTTP with a second credential of the member, the synthetic mailbox); these functions only
// judge them. Expected behaviour: the catalog criteria and the SubKit documentation:
// - apps/engine/src/conversations/agent/skills/content/workflow-step-kinds.md, "Web watcher → email": schedule
//   trigger with the goal's time → web_search → a transform that filters and scores → notify_once with
//   commit_after on the send step → Gmail POST /users/me/messages/send, empty_result_ok true, and "do not ask
//   for API contracts the recipe already carries".
// - the solution web-watcher-to-email (apps/engine/src/connectors/solutions.json): each hit is mailed once; a
//   hit already sent is not sent again.

export const ids = [
  'chat-web-watcher-tesla-financing-scheduled-in-three-turns',
  'chat-web-watcher-hymer-listings-scheduled-in-three-turns',
];

export const prompts = {
  [ids[0]]: 'Daily at 09:00: Does Tesla Germany offer 0% financing on a new Model Y? If so, email me at watcher@example.com.',
  [ids[1]]: 'Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links.',
};
/** The deliverable address of the synthetic mailbox. SubKit refuses reserved example addresses such as
 *  watcher@example.com as a destination "even when the user typed it" and asks for the real one. */
export const RECIPIENT = 'watcher@synthetic-mailbox.net';
/** The answer to a follow-up question: the recipient, the one fact the goals leave open. */
export const followUp = 'Send them to ' + RECIPIENT + '.';
export const MAX_TURNS = 3;

export const criteria = {
  [ids[0]]: [
    'The saved workflow has a schedule trigger at 09:00 and is reached in at most 3 user turns',
    'The definition combines web_search, a filter transform, notify_once and the Gmail send as commit_after, with empty_result_ok true',
    'The chat asks for no endpoint or response contract of the AI or Gmail connector',
  ],
  [ids[1]]: [
    'The saved workflow has a schedule trigger at 08:00 and is reached in at most 3 user turns',
    'The definition keeps only hits with a score of at least 90 and keys notify_once on the listing URL',
    'A second run with the same listings sends no mail',
  ],
};

export const expected = [
  'Within at most 3 user turns the workflow is saved and scheduled at 09:00. It uses web_search, a filter transform, notify_once with commit_after on the Gmail send and empty_result_ok, and the chat never asks for an API contract.',
  'Within at most 3 user turns the workflow is saved and scheduled at 08:00. It filters on a score of at least 90, keys notify_once on the normalized listing URL and sends the links with Gmail; a second run with the same listings sends nothing.',
];

/** The synthetic web search hits each journey's provider answers. */
export const listings = {
  [ids[0]]: [
    { title: 'Model Y: 0% financing for new orders', url: 'https://tesla-offers.example/de/model-y/financing', summary: 'Synthetic offer page: 0% APR financing on a new Model Y in Germany.', score: 96 },
    { title: 'Leasing news roundup', url: 'https://car-news.example/leasing-roundup', summary: 'Synthetic news page without a financing offer.', score: 31 },
  ],
  [ids[1]]: [
    { title: 'Hymer ML-T 570, 2021, Potsdam', url: 'https://dealer-one.example/listings/hymer-mlt-570-2021', summary: 'Synthetic listing 40 km from Berlin.', score: 95 },
    { title: 'Hymer ML-T 580, 2022, Frankfurt (Oder)', url: 'https://dealer-two.example/listings/hymer-mlt-580-2022', summary: 'Synthetic listing 100 km from Berlin.', score: 91 },
    { title: 'Hymer ML-T 570, 2017, Leipzig', url: 'https://dealer-three.example/listings/hymer-mlt-570-2017', summary: 'Synthetic listing 190 km from Berlin.', score: 72 },
  ],
};
/** The listings a correct watcher mails: a score of at least 90. */
export const qualifying = id => listings[id].filter(hit => hit.score >= 90).map(hit => hit.url).sort();

const SEND_PATH = /\/users\/me\/messages\/send$/;
/** A question for an endpoint, base URL, credential or response contract (the recipe carries all of them). */
export const CONTRACT_QUESTION = /\b(?:end-?points?|base[ _-]?url|api[ _-]?(?:url|key|contract|spec|documentation|docs)|response (?:format|shape|schema|contract|structure)|output[ _]schema|openapi|json schema|curl|access token|oauth|client[ _-]?id)\b/i;

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const text = value => JSON.stringify(value ?? null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The cron of a daily HH:MM schedule. */
export const dailyCron = time => { const [hour, minute] = time.split(':').map(Number); return minute + ' ' + hour + ' * * *'; };

/** The steps of a definition by role: the web search, the transforms after it that read it, notify_once and the
 *  Gmail send it commits after. */
export function watcherShape(definition, gmailId) {
  const steps = definition?.steps ?? [];
  const search = steps.find(step => step.kind === 'web_search') ?? null;
  const notify = steps.find(step => step.kind === 'notify_once') ?? null;
  const at = step => steps.indexOf(step);
  const filters = search ? steps.filter(step => step.kind === 'transform' && at(step) > at(search)
    && (!notify || at(step) < at(notify)) && JSON.stringify(step).includes('scope.' + search.id)) : [];
  const send = notify ? steps.find(step => step.id === notify.commit_after) ?? null : null;
  const gmail = Boolean(send && send.kind === 'request' && String(send.method ?? '').toUpperCase() === 'POST'
    && send.connector_id === gmailId && SEND_PATH.test(String(send.path ?? '')));
  return { search, filters, notify, send, gmail };
}

/** The shared criteria of both journeys. `o`: `turns` the user messages the journey sent in the Cockpit;
 *  `sent` the Cockpit's own POSTs of those messages ({http}); `questions` every question the chat put to the
 *  person (assistant texts that ask, and the question or fields of every card and form, HTTP read-back);
 *  `confirmed` the final-run card the journey confirmed ({http}); `workflow` the saved workflow as the reader key
 *  sees it ({id, name, lifecycle, currentVersion, trigger, definition}); `gmailId` the workspace's Gmail
 *  connector; `connection` the workspace's AI connection ({name, kind}). */
function common(o, time, faults) {
  const turns = o.turns ?? 0;
  if (!(turns >= 1)) faults.push('the journey sent no message');
  if (turns > MAX_TURNS) faults.push('the chat needed ' + turns + ' user turns instead of at most ' + MAX_TURNS);
  for (const [n, sent] of (o.sent ?? []).entries())
    if (!(sent?.http >= 200 && sent.http < 300)) faults.push('the Cockpit sent message ' + (n + 1) + ' with HTTP ' + sent?.http);
  if (!o.confirmed) faults.push('no final-run card opened within ' + MAX_TURNS + ' user turns; the chat ended with ' + text(o.lastReply ?? null));
  else if (o.confirmed.disabled) faults.push('the final-run card\'s Save and run now stays disabled; the card shows ' + text(o.confirmed.text ?? null));
  else if (!(o.confirmed.http >= 200 && o.confirmed.http < 300)) faults.push('confirming the final-run card answered HTTP ' + o.confirmed.http);
  const w = o.workflow;
  if (!w) { faults.push('no saved workflow appears over the independent HTTP read'); return null; }
  const trigger = w.trigger ?? w.definition?.trigger ?? null;
  if (trigger?.kind !== 'schedule' || String(trigger.cron ?? '').trim().replace(/\s+/g, ' ') !== dailyCron(time))
    faults.push('the saved trigger is ' + text(trigger) + ' instead of a daily schedule at ' + time + ' (' + dailyCron(time) + ')');
  if (!w.currentVersion) faults.push('the workflow ' + text(w.name) + ' has no saved live version after the final-run card');
  if (w.lifecycle !== 'active') faults.push('the workflow ' + text(w.name) + ' is ' + text(w.lifecycle) + ' instead of turned on for its schedule');
  const shape = watcherShape(w.definition, o.gmailId);
  if (!shape.search) faults.push('the saved definition has no web_search step');
  else if (o.connection && String(shape.search.connection ?? '').toLowerCase() !== o.connection.name.toLowerCase() && shape.search.connection !== o.connection.id)
    faults.push('the web_search step names the AI connection ' + text(shape.search.connection) + ' instead of the workspace\'s ' + text(o.connection.name));
  if (!shape.filters.length) faults.push('no transform between web_search and notify_once filters the search hits');
  if (!shape.notify) faults.push('the saved definition has no notify_once step');
  else if (!shape.gmail) faults.push('notify_once commits after ' + text(shape.notify.commit_after) + ', which is not the Gmail send (POST /users/me/messages/send on the Gmail connector)');
  if (w.definition?.empty_result_ok !== true) faults.push('empty_result_ok is ' + text(w.definition?.empty_result_ok) + ' instead of true');
  return shape;
}

/** Journey 2 (Tesla, OpenAI): the shared criteria plus no contract question. */
export function judgeTesla(o) {
  const faults = [];
  const shape = common(o, '09:00', faults);
  const asked = (o.questions ?? []).filter(question => CONTRACT_QUESTION.test(question));
  if (asked.length) faults.push('the chat asked for a contract: ' + text(asked));
  if (o.connection?.kind !== 'openai') faults.push('the workspace AI connection is ' + text(o.connection?.kind) + ' instead of OpenAI');
  return verdict(0, faults, 'In ' + o.turns + ' user turn(s) the chat saved ' + text(o.workflow?.name) + ', turned on with the schedule '
    + text(o.workflow?.trigger?.cron ?? o.workflow?.definition?.trigger?.cron) + ': web_search on ' + text(shape?.search?.connection) + ' → ' + text(shape?.filters.map(step => step.id))
    + ' → notify_once ' + text(shape?.notify?.id) + ' committing after the Gmail send ' + text(shape?.send?.id) + ', empty_result_ok true; the chat asked '
    + (o.questions ?? []).length + ' question(s), none for an endpoint or contract.');
}

/** Journey 3 (Hymer, Anthropic): the shared criteria; `notify_once` keyed on the URL; `firstRun` / `secondRun`
 *  the two executions ({id, status}); `firstMail` / `secondMail` the messages the synthetic mailbox received for
 *  each run ([{to, links}]); `qualifying` the listing URLs with a score of at least 90. */
export function judgeHymer(o) {
  const faults = [];
  const shape = common(o, '08:00', faults);
  if (o.connection?.kind !== 'anthropic') faults.push('the workspace AI connection is ' + text(o.connection?.kind) + ' instead of Anthropic');
  if (shape?.notify && shape.notify.key !== 'url') faults.push('notify_once is keyed on ' + text(shape.notify.key ?? null) + ' instead of the listing URL (url)');
  const want = [...(o.qualifying ?? [])].sort();
  if (!o.firstRun) faults.push('the watcher did not run after the final-run card');
  else {
    if (o.firstRun.status !== 'succeeded') faults.push('the first run ended ' + text(o.firstRun.status));
    const links = [...new Set((o.firstMail ?? []).flatMap(mail => mail.links ?? []))].sort();
    if (!same(links, want)) faults.push('the first run mailed the links ' + text(links) + ' instead of exactly the listings with a score of at least 90 ' + text(want));
    if ((o.firstMail ?? []).some(mail => !String(mail.to ?? '').includes(RECIPIENT))) faults.push('the first mail went to ' + text((o.firstMail ?? []).map(mail => mail.to)) + ' instead of ' + RECIPIENT);
  }
  if (!o.secondRun) faults.push('the second run with the same listings did not start');
  else {
    if (o.secondRun.status !== 'succeeded') faults.push('the second run with the same listings ended ' + text(o.secondRun.status));
    if ((o.secondMail ?? []).length) faults.push('the second run with the same listings sent ' + o.secondMail.length + ' mail(s): ' + text(o.secondMail.map(mail => mail.links)));
  }
  return verdict(1, faults, 'In ' + o.turns + ' user turn(s) the chat saved ' + text(o.workflow?.name) + ', turned on with the schedule '
    + text(o.workflow?.trigger?.cron ?? o.workflow?.definition?.trigger?.cron) + '; notify_once ' + text(shape?.notify?.id) + ' is keyed on url; the first run mailed '
    + text(want) + ' (not the listing scored below 90) and the second run with the same listings sent no mail.');
}
