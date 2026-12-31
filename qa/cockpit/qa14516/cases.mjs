// QA-14516: the pure verdicts of the cockpit journeys. journey.mjs collects the observations (Cockpit in
// Chromium sessions, MCP over HTTP and HTTP with a second credential); these functions only judge them.
// Expected behaviour: the catalog criteria and the SubKit documentation:
// - apps/engine/src/http/reference/first-workflow.en.md, "Try it out" and "Confirm it once": up to the trial
//   run SubKit asks nothing and nothing outside SubKit changes; a new workflow touches nothing until a person
//   confirms the one final card.
// - apps/engine/src/http/reference/when-subkit-asks.en.md and mcp-clients.en.md: an MCP write that needs a
//   person answers needs_confirm with an approval_url; the person selects Allow once or Decline in the browser;
//   Allow once permits exactly this one call, which the client runs with confirm_tool_call; declined, nothing runs.

export const ids = [
  'chat-first-draft-saved-automatically-before-final-run',
  'chat-mcp-declines-task-save-and-retries-with-new-approval',
];

export const criteria = {
  [ids[0]]: [
    'The draft appears in Workflows as an inactive version before any click',
    'No execution exists and the workflow is not turned on before the final-run card is confirmed',
    'No separate draft-save card appears; the final-run card is the only open card',
  ],
  [ids[1]]: [
    "Decline prevents an assistant's pending save_task request from storing any task. A fresh request and browser Allow once permit one task to be stored, with no run started.",
  ],
};

export const expected = [
  'The draft is saved as an inactive version without a click. No workflow is turned on, no execution exists, and the final-run card is the only open decision.',
  "Decline prevents an assistant's pending save_task request from storing any task. A fresh request and browser Allow once permit one task to be stored, with no run started.",
];

/** The lifecycle of a workflow that is turned on (runs in production). */
export const ACTIVE = 'active';
/** The final-run card: the open confirm card of the conversation's pending "save, turn on and run" decision
 *  (`pending` is the Engine's resume summary of that decision: {id, tool_call_id, tool_name, intent_kind}). */
export const isFinalRunCard = (card, pending) => card?.state === 'open' && card.kind === 'confirm' && card.tool_name === 'ask_user_confirm'
  && pending?.tool_name === 'ask_user_confirm' && pending.intent_kind === 'save_workflow_draft'
  && (card.id === pending.id || (card.tool_call_id != null && card.tool_call_id === pending.tool_call_id));

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const text = value => JSON.stringify(value ?? null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Journey 1. `askBeforeWriting` the member's setting read back with the reader key before the chat;
 *  `sent` the Cockpit's own POST of the message ({http}); `clicks` the clicks the journey made (always 0);
 *  `timeline` the HTTP snapshots the reader key polled until the final-run card opened ([{added: [{id,
 *  lifecycle}], cards: [{id, kind, state, tool_name, tool_call_id}], pending}]); `finalCard` whether the
 *  final-run card opened; `addedIds` the new workflow ids; `workflow` the new workflow ({id, name, lifecycle,
 *  currentVersion, draftVersion}); `executions` its executions (reader key); `workspaceExecutions` every
 *  execution of the workspace (owner key: {id, workflow_id, hold_writes}); `cards` / `pending` the
 *  conversation's cards and pending decision at the end; `cockpit` the open chat ({openCards: visible
 *  approval cards, runNow: visible final-run buttons}) and a fresh Cockpit session ({listed: the workflow's
 *  name shown under Workflows}).
 *  A trial run before the card is part of the flow ("Try it out", first-workflow.en.md): it holds back every
 *  write, so it is not an execution of the workflow; any execution that does not hold its writes back is. */
export function judgeDraftBeforeFinalRun(o) {
  const faults = [];
  if (o.askBeforeWriting !== false) faults.push("the member's ask-before-writing setting reads " + text(o.askBeforeWriting) + ' instead of off');
  if (!(o.sent?.http >= 200 && o.sent.http < 300)) faults.push('the Cockpit sent the message with HTTP ' + o.sent?.http);
  if (o.clicks !== 0) faults.push('the journey clicked ' + o.clicks + ' times');
  const timeline = o.timeline ?? [];
  const added = o.workflow ?? null;
  const cardsSeen = [...timeline.flatMap(row => row.cards ?? []), ...(o.cards ?? [])];
  if (!o.finalCard) faults.push('no final-run card opened; the conversation shows the cards ' + text([...new Map(cardsSeen.map(card => [card.id, card.tool_name + '/' + card.kind + '/' + card.state])).values()]) + ' and the pending decision ' + text(o.pending?.intent_kind ?? null));
  // Criterion 1: the draft is in Workflows as an inactive version, without a click.
  const addedIds = o.addedIds ?? [];
  if (!added) faults.push('no new workflow appears in Workflows without a click');
  else {
    if (addedIds.length !== 1) faults.push('the independent HTTP read lists ' + addedIds.length + ' new workflows instead of one');
    if (!added.draftVersion) faults.push('the saved workflow ' + text(added.name) + ' has no stored draft version');
    if (added.currentVersion) faults.push('the workflow ' + text(added.name) + ' already has a live version ' + text(added.currentVersion));
    if (o.cockpit?.listed !== true) faults.push('a fresh Cockpit session does not list ' + text(added.name) + ' under Workflows');
  }
  // Criterion 2: not turned on and no execution before the final-run card is confirmed.
  const lifecycles = [...timeline.flatMap(row => row.added ?? []), ...(added ? [added] : [])].map(row => row.lifecycle);
  if (lifecycles.includes(ACTIVE)) faults.push('the workflow is turned on (lifecycle ' + text(ACTIVE) + ') before the final-run card is confirmed');
  const runs = [...(o.executions ?? []), ...(o.workspaceExecutions ?? []).filter(row => addedIds.includes(row.workflow_id) || row.hold_writes !== true)];
  const real = [...new Map(runs.map(row => [row.id, row])).values()];
  if (real.length) faults.push(real.length + ' executions exist before the final-run card is confirmed: ' + text(real.map(row => ({ id: row.id, workflow: row.workflow_id ?? null, hold_writes: row.hold_writes ?? null }))));
  // Criterion 3: no separate draft-save card at any time; the final-run card is the only open card.
  const finalIds = new Set(cardsSeen.filter(card => isFinalRunCard(card, o.pending ?? timeline.at(-1)?.pending)).map(card => card.id));
  const others = [...new Map(cardsSeen.filter(card => !finalIds.has(card.id)).map(card => [card.id, card])).values()];
  if (others.length) faults.push('besides the final-run card the conversation showed ' + text(others.map(card => ({ tool: card.tool_name, kind: card.kind, state: card.state, question: card.question ?? null }))));
  const open = (o.cards ?? []).filter(card => card.state === 'open');
  if (o.finalCard && !(open.length === 1 && finalIds.has(open[0].id))) faults.push('the open cards are ' + text(open.map(card => card.tool_name + '/' + card.kind)) + ' instead of the final-run card alone');
  if (o.finalCard && o.cockpit?.openCards !== 1) faults.push('the Cockpit chat shows ' + o.cockpit?.openCards + ' open cards instead of one');
  if (o.finalCard && o.cockpit?.runNow !== 1) faults.push('the Cockpit chat shows ' + o.cockpit?.runNow + ' final-run buttons instead of one');
  const trials = (o.workspaceExecutions ?? []).filter(row => row.hold_writes === true && !addedIds.includes(row.workflow_id)).length;
  return verdict(0, faults, 'Without a click, ' + text(added?.name) + ' was saved as an inactive draft version (lifecycle ' + text(added?.lifecycle)
    + ', no live version) and listed under Workflows in a fresh Cockpit session; it had no execution (' + trials + ' trial run with writes held back)'
    + ', and the final-run card was the only card, over HTTP and in the Cockpit.');
}

/** Journey 4. `first` / `second` the two MCP save_task requests ({status, toolCallId, approvalOrigin}); `base`
 *  the Engine origin; `beforeDecline` / `beforeAllow` the member's tasks with that name (reader key) while a
 *  request waits; `declined` / `allowed` the Cockpit approval page ({http: the page's own decide request,
 *  heading: the confirmation it shows afterwards, "Declined" or "Allowed…"}); `rejected` the confirm_tool_call after Decline ({protocolError, ok, code,
 *  taskId}); `confirmed` the confirm_tool_call after Allow once ({protocolError, ok, code, taskId});
 *  `afterDecline` / `afterAllow` the member's task ids with that name (reader key); `adminAfterDecline` /
 *  `adminAfterAllow` the same over the owner's key; `runs` the runs of the stored task (reader key). */
export function judgeDeclineThenAllow(o) {
  const faults = [];
  const first = o.first ?? {}, second = o.second ?? {};
  for (const [label, request] of [['first', first], ['fresh', second]]) {
    if (request.status !== 'needs_confirm') faults.push('the ' + label + ' save_task request answered ' + text(request.status) + ' instead of needs_confirm');
    else if (request.approvalOrigin !== o.base) faults.push('the ' + label + ' approval link points at ' + text(request.approvalOrigin) + ' instead of the Engine');
  }
  if (first.toolCallId && second.toolCallId === first.toolCallId) faults.push('the fresh request reused the declined approval ' + text(first.toolCallId));
  if (!same(o.beforeDecline, [])) faults.push('a pending request already stored ' + text(o.beforeDecline));
  if (!(o.declined?.http >= 200 && o.declined.http < 300) || !/^Declined/.test(o.declined?.heading ?? '')) faults.push('Decline on the approval page answered HTTP ' + o.declined?.http + ' and showed ' + text(o.declined?.heading));
  const rejected = o.rejected ?? {};
  if (!(rejected.protocolError === true || rejected.ok === false) || rejected.taskId) faults.push('confirm_tool_call after Decline answered ' + text(rejected) + ' instead of a refusal');
  if (!same(o.afterDecline, [])) faults.push('after Decline the member\'s tasks hold ' + text(o.afterDecline));
  if (!same(o.adminAfterDecline, [])) faults.push('after Decline the owner\'s task API lists ' + text(o.adminAfterDecline));
  if (!same(o.beforeAllow, [])) faults.push('the fresh pending request already stored ' + text(o.beforeAllow));
  if (!(o.allowed?.http >= 200 && o.allowed.http < 300) || !/^Allowed/.test(o.allowed?.heading ?? '')) faults.push('Allow once on the approval page answered HTTP ' + o.allowed?.http + ' and showed ' + text(o.allowed?.heading));
  const confirmed = o.confirmed ?? {};
  if (confirmed.ok !== true || confirmed.protocolError || !confirmed.taskId) faults.push('confirm_tool_call after Allow once answered ' + text(confirmed) + ' instead of the stored task');
  else {
    if (!same(o.afterAllow, [confirmed.taskId])) faults.push('after Allow once the member\'s tasks hold ' + text(o.afterAllow) + ' instead of exactly ' + text([confirmed.taskId]));
    if (!same(o.adminAfterAllow, [confirmed.taskId])) faults.push('after Allow once the owner\'s task API lists ' + text(o.adminAfterAllow) + ' instead of exactly ' + text([confirmed.taskId]));
    if (o.runs !== 0) faults.push('the stored task has ' + text(o.runs) + ' runs instead of none');
  }
  return verdict(1, faults, 'Decline left no task (member and owner read-back empty, confirm_tool_call refused with '
    + text(rejected.code) + '); a fresh request with Allow once in the browser stored exactly ' + text(confirmed.taskId) + ' with 0 runs.');
}
