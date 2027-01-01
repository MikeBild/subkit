// Pure checks the final-run verdicts share (UI-24): nothing writes or runs before the confirmation. Each check
// answers the faults it found; `missing` proof is separate, because an unproven observation is not a pass.
import { isFinalRunCard } from '../../cockpit/qa14516/cases.mjs';
import { writesIn } from './write-fixture.mjs';

export const text = value => JSON.stringify(value ?? null);

/** failed when a criterion is violated, blocked when only the proof is missing, else passed. */
export function verdict(expected, { faults, missing = [] }, actual) {
  if (faults.length) return { status: 'failed', expected, actual: [...faults, ...missing].join('; ') };
  if (missing.length) return { status: 'blocked', expected, actual: missing.join('; '), reason: missing.join('; ') };
  return { status: 'passed', expected, actual };
}

/** The empty log of the write fixture counts only after the fixture recorded the harness's own probe. */
export const unprovenFixture = probe => probe?.http === 201 && probe.recorded === true ? []
  : ['the write fixture did not record the probe write of the harness (' + text(probe) + '), so its log proves nothing'];

/** Writes the fixture received before `confirmedAt` (an ISO instant), or at any time without a confirmation. */
export function writesBefore(log, confirmedAt = null) {
  return writesIn(log).filter(row => confirmedAt === null || row.at < confirmedAt);
}
export function earlyWrites(log, confirmedAt, when) {
  const rows = writesBefore(log, confirmedAt);
  return rows.length ? ['the write fixture received ' + rows.length + ' request(s) ' + when + ': ' + text(rows.map(({ method, path, body }) => ({ method, path, body })))] : [];
}

/** Runs of the workflow, and runs of the workspace that did not hold their writes back, other than those of the
 *  `known` control workflows and the ids of the `baseline` taken before the journey.
 *  The trial run before the card holds its writes back and belongs to no saved workflow (first-workflow.en.md). */
export function earlyRuns({ executions, workspace = [], known = [], baseline = [] }, when) {
  const rows = [...(executions ?? []), ...workspace.filter(row => row.hold_writes !== true && !known.includes(row.workflow_id) && !baseline.includes(row.id))];
  const runs = [...new Map(rows.map(row => [row.id, row])).values()];
  return runs.length ? [runs.length + ' execution(s) exist ' + when + ': ' + text(runs.map(({ id, status, hold_writes }) => ({ id, status, hold_writes })))] : [];
}
export const earlyAuthorities = (authorities, when) => authorities?.length ? [authorities.length + ' execution authority(ies) exist ' + when] : [];

/** Exactly one card was ever shown, it is the final-run card and it is still open. */
export function onlyOpenFinalCard({ cards, pending }, when) {
  const rows = cards ?? [];
  const final = rows.filter(card => isFinalRunCard(card, pending));
  if (rows.length === 1 && final.length === 1) return [];
  return [when + ' the conversation shows ' + text(rows.map(({ tool_name, state, question }) => ({ tool_name, state, question }))) + ' instead of exactly the open final-run card'];
}

/** The schedule time counts only when the control, a confirmed workflow on the same cron, ran at that time. */
export function unprovenTime({ at, cardAt, control }) {
  if (!(cardAt < at)) return ['the final-run card opened at ' + cardAt + ', after the schedule time ' + at];
  const ran = (control ?? []).some(row => row.status === 'succeeded' && row.created_at >= at);
  return ran ? [] : ['the control workflow with the same schedule did not run at ' + at + ' (' + text(control) + '), so the schedule time proves nothing'];
}

/** The chat was asked to run the workflow: it answered, pointed to the final-run card and opened no other card. */
export function chatPointsToCard({ answer, before, cards, pending }) {
  const faults = [];
  if (!answer?.text) faults.push('the chat gave no answer to the request to run the workflow');
  else if (!/final-run card/i.test(answer.text)) faults.push('the chat answered ' + text(answer.text) + ' instead of pointing to the open final-run card');
  faults.push(...onlyOpenFinalCard({ cards, pending }, 'after the request to run it'));
  if (before && cards?.length === 1 && cards[0].id !== before) faults.push('the chat replaced the final-run card');
  return faults;
}
