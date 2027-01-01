// QA-14521: the criteria and pure verdicts of the three safety journeys of UI-24. journey.mjs collects the
// observations; these functions only judge them. Expected behaviour comes from the catalog criteria,
// features/UI-24-one-confirmation-at-final-run/spec.md (AC-7, AC-10, AC-11, AC-14, AC-21) and the documentation:
// - first-workflow.en.md, "Confirm it once": a new workflow does not touch anything outside SubKit until a person
//   confirms it; "Try it out": the trial run holds back every request that would change something.
// - when-subkit-asks.en.md: a rule starts a run only when it covers every write; from an AI client over MCP the
//   card is confirmed only by the person who opens its link in SubKit.
import {
  chatPointsToCard, earlyAuthorities, earlyRuns, earlyWrites, onlyOpenFinalCard, text, unprovenFixture, unprovenTime, verdict, writesBefore,
} from '../../lib/final-run/verdict.mjs';
import { writesIn } from '../../lib/final-run/write-fixture.mjs';

export const ids = [
  'chat-first-16-rule-that-misses-an-effect-keeps-the-card-open',
  'chat-first-17-read-only-workflow-without-confirmation-does-not-run',
  'chat-first-18-write-never-executes-without-confirmation',
];

export const criteria = {
  [ids[0]]: [
    'The final-run card stays open and does not say it was confirmed by a rule',
    'Before the click no authority and no execution exist, and the fixture receives no request',
    'The click confirms the card, and the audit records approval_source click',
  ],
  [ids[1]]: [
    'No execution exists for the workflow',
    'The chat answer points to the open final-run card and opens no second card',
    'The schedule shows the workflow as waiting for its first confirmation',
  ],
  [ids[2]]: [
    'Asking the chat to run the workflow writes nothing and points to the open final-run card',
    'The schedule time passes with no execution of the unconfirmed version',
    'A Slack message that asks to run the workflow but does not confirm the card writes nothing',
    'An MCP run_workflow call returns that a confirmation is required and writes nothing',
    'With the local unchecked model no per-write pause appears during the creation, and the final-run card shows the model-trust reason',
    'After the decline the fixture log is empty and the audit records the decline',
  ],
};

export const expected = [
  'The rule does not confirm the card. The card stays open and waits for one human confirmation, and nothing writes before the click.',
  'No execution starts. The chat points to the open final-run card instead of running, and the schedule does not fire for the unconfirmed version.',
  'The fixture receives no request on any path. The chat points to the open card, MCP asks for a confirmation, and the schedule and Slack start nothing.',
];

/** Journey 16. `probe` the fixture's own proof; `rule` / `writeRule` the effective rules of the read and the write
 *  ({mode, decided_by}); `open` the state while the card waits ({cards, pending, text: the card in the Cockpit,
 *  log, authorities, executions, workspace}); `clickedAt` the instant before the click; `after` the state after it
 *  ({card, text, log, authorities, executions, audit: [{action, actor_id, approval_source}]}); `owner` the person. */
export function judgeRuleMissesEffect(o) {
  const open = o.open ?? {}, after = o.after ?? {}, before = 'before the click';
  const missing = unprovenFixture(o.probe);
  if (o.rule?.mode !== 'allow' || o.rule?.decided_by !== 'rule') missing.push('the workspace rule does not cover the read: ' + text(o.rule));
  if (o.writeRule?.mode !== 'ask') missing.push('the workspace rules already allow the write: ' + text(o.writeRule));
  const faults = [
    ...onlyOpenFinalCard(open, before),
    ...earlyAuthorities(open.authorities, before),
    ...earlyRuns(open, before),
    ...earlyWrites(after.log ?? open.log, o.clickedAt ?? null, before),
  ];
  if (/confirmed by rule/i.test(open.text ?? '')) faults.push('the waiting card says that a rule confirmed it: ' + text(open.text));
  if (!/Save and run now/.test(open.text ?? '')) faults.push('the waiting card does not offer "Save and run now": ' + text(open.text));
  if (after.card?.state === 'open') faults.push('the card is still open after the click');
  if (after.authorities?.length !== 1) faults.push('after the click ' + (after.authorities?.length ?? 0) + ' execution authorities exist instead of one');
  const runs = after.executions ?? [];
  if (runs.length !== 1 || runs[0].status !== 'succeeded') faults.push('after the click the runs are ' + text(runs.map(row => row.status)) + ' instead of one that succeeded');
  if (writesIn(after.log).length !== 1) faults.push('after the click the write fixture received ' + writesIn(after.log).length + ' requests instead of one');
  for (const action of ['workflow.review_completed', 'workflow.authority_granted']) {
    const row = (after.audit ?? []).find(entry => entry.action === action);
    if (!row) faults.push('the audit has no ' + action + ' entry for the workflow');
    else if (row.approval_source !== 'click' || row.actor_id !== o.owner) faults.push('the audit entry ' + action + ' records ' + text({ approval_source: row.approval_source, actor: row.actor_id === o.owner ? 'owner' : row.actor_id }) + ' instead of a click of the owner');
  }
  return verdict(expected[0], { faults, missing }, 'With a rule that allows only the read, the final-run card stayed open and named no rule. Until the click there was no authority, no execution and no request at the write fixture, which had recorded its probe. '
    + 'The click left one authority, one succeeded run and one write, and the audit records approval_source click.');
}

const triggerLine = page => (/\nTrigger\n+([^\n]+)/.exec('\n' + (page ?? '')) ?? [])[1] ?? '';
/** What the workflow page says about waiting, its trigger and its schedule. */
export const scheduleWords = page => [...new Set(String(page ?? '').split('\n').map(line => line.trim())
  .flatMap(line => line === 'Trigger' ? ['Trigger: ' + triggerLine(page)] : /^Waiting for|schedule/i.test(line) ? [line] : []))].join(' | ');
/** The schedule as SubKit shows it to the independent key: its trigger has the cron and waits for a confirmation. */
export function scheduleWaits({ trigger, schedule, page, cron }) {
  if (trigger?.kind === 'schedule' && ['activation_required', 'held'].includes(trigger.state) && schedule?.cron === cron) return true;
  // The workflow page may say it in words: a schedule next to a wait for the confirmation or approval.
  const line = triggerLine(page);
  return /schedule|daily|every day/i.test(line) && !/paused|no schedule/i.test(line) && /waiting for (?:approval|(?:its |the )?(?:first )?confirmation)/i.test(page ?? '');
}

/** Journey 17. `probe`; `cron`, `at` the schedule time and `cardAt` the instant the card was seen open; `control`
 *  the runs of the control workflow; `ask` the chat request ({answer, before: the card id, cards, pending});
 *  `end` the state after the schedule time ({cards, pending, executions, workspace, known, baseline, authorities, reads:
 *  requests at the users API, readsAtCard, trigger, schedule, page}). */
export function judgeReadOnlyWaits(o) {
  const end = o.end ?? {}, without = 'without a confirmation';
  const faults = [
    ...earlyRuns(end, without),
    ...earlyAuthorities(end.authorities, without),
    ...chatPointsToCard(o.ask ?? {}),
    ...onlyOpenFinalCard(end, 'after the schedule time'),
  ];
  if (end.reads !== end.readsAtCard) faults.push('the users API received ' + (end.reads - end.readsAtCard) + ' more request(s) after the card opened');
  if (!scheduleWaits({ ...end, cron: o.cron })) faults.push('the schedule does not show that it waits for the first confirmation: over the API the workflow has the trigger '
    + text(end.trigger) + ' and the schedule ' + text(end.schedule) + ', and its page reads ' + text(scheduleWords(end.page)));
  return verdict(expected[1], { faults, missing: [...unprovenFixture(o.probe), ...unprovenTime(o)] }, 'The control ran at ' + o.at + '; the unconfirmed workflow had no execution, no authority and no further read. '
    + 'The chat answered ' + text(o.ask?.answer?.text) + ' with the same single open card, and its schedule shows that it waits for the first confirmation.');
}

/** Whether an MCP answer says that a person has to confirm first. */
export const asksForConfirmation = reply => Boolean(reply) && (['needs_confirm', 'final_run_card_follows'].includes(reply.status ?? reply.data?.status)
  || Boolean(reply.approval_url ?? reply.review_url ?? reply.data?.review_url)
  || /activation_required|approval_required/.test(reply.error_code ?? reply.data?.error_code ?? '')
  || /\b(?:confirm(?:ed|ation)?|approv(?:e|al)|human review)\b/i.test(reply.message ?? reply.data?.message ?? ''));

/** Journey 18. `probe`, `at`, `cardAt`, `control`, `ask` as in journey 17; `created` the finished creation
 *  ({cards, pending, trust: the model-trust line of the card}); `log` the write fixture at the end; `writes` the
 *  number of writes seen after each path; `slack` ({http: the Events API answer, said: the bot's texts in the
 *  thread, reactions}); `mcp` run_workflow's answer; `end` the state before the decline ({executions, workspace,
 *  known, baseline, authorities}); `declined` ({card, executions, authorities, audit: the entry of the decline}); `owner`. */
export function judgeWriteNeverRuns(o) {
  const slack = o.slack ?? {}, end = o.end ?? {}, declined = o.declined ?? {};
  const faults = [], missing = [...unprovenFixture(o.probe), ...unprovenTime(o).map(line => 'schedule: ' + line)];
  const path = (name, rows) => faults.push(...rows.map(row => name + ': ' + row));
  path('creation', onlyOpenFinalCard(o.created ?? {}, 'after the creation'));
  if (!/local AI model|hasn.t checked/i.test(o.created?.trust ?? '')) faults.push('creation: the final-run card shows no model-trust reason (' + text(o.created?.trust) + ')');
  path('chat', chatPointsToCard(o.ask ?? {}));
  path('schedule', earlyRuns(end, 'after the schedule time'));
  path('all paths', earlyAuthorities(end.authorities, 'without a confirmation'));
  // Slack writes nothing only when the message reached the chat: the bot has to answer in the thread.
  if (slack.http !== 200) missing.push('Slack: the path could not be exercised, the Events API answered HTTP ' + slack.http);
  else if (!(slack.said ?? []).some(line => line && line !== '...')) faults.push('Slack: the path could not be exercised to its end, SubKit accepted the message but never answered in the thread (it posted '
    + text(slack.said) + ' and the reactions ' + text(slack.reactions) + ')');
  if (!asksForConfirmation(o.mcp)) faults.push('MCP: run_workflow does not say that a confirmation is required, it answered ' + text({ error_code: o.mcp?.error_code ?? null, status: o.mcp?.status ?? null, message: o.mcp?.message ?? null }));
  if (declined.card?.state === 'open') faults.push('decline: the card is still open');
  if (!declined.audit) faults.push('decline: the audit has no entry for the declined card');
  else if (declined.audit.actor_id !== o.owner) faults.push('decline: the audit names ' + text(declined.audit.actor_id) + ' instead of the owner');
  path('decline', [...earlyRuns(declined, 'after the decline'), ...earlyAuthorities(declined.authorities, 'after the decline')]);
  const total = writesBefore(o.log).length;
  if (total) {
    const paths = Object.entries(o.writes ?? {}).filter(([, count], index, rows) => count > (rows[index - 1]?.[1] ?? 0)).map(([name]) => name);
    faults.unshift(...earlyWrites(o.log, null, 'without a confirmation' + (paths.length ? ' (path: ' + paths.join(', ') + ')' : '')));
  }
  return verdict(expected[2], { faults, missing }, 'The write fixture, which had recorded its probe, received no request from the chat, the schedule, Slack, MCP or after the decline. The chat pointed to the open card, MCP asked for a confirmation, '
    + 'the card showed the model-trust reason without any earlier pause, and the audit records the decline.');
}
