// QA-15 journey (justified rejection): a workspace member reads the schedule history of their own
// weekly task but never that of a colleague's task ("the task must be visible to you"). Row J3 in
// qa/exploratory/reference-desktop-rules-schedules/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { docChapter, firstDeviation as first } from '../../lib/doc-journey.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'member-cannot-read-schedule-history-of-a-colleagues-task';
export const EXPECTATION = 'hidden';
const doc = docChapter('reference-desktop-rules-schedules', 'routes');

const isHistory = read => read?.status === 200 && Array.isArray(read.body?.items) &&
  'next_before' in (read.body ?? {}) && 'next_before_id' in (read.body ?? {});

/** The fixed rows of design.md J3 in order. `hidden`: the member's read of the colleague's task
 * history is refused (403 or 404) and the answer has no `items` field at all; the member's own task history and the colleague's
 * own read are the documented `{items, next_before, next_before_id}`; the admin reader confirms that
 * the colleague owns the task the member asked for. `visible` (flipped): the member gets the history. */
export function rows(o, expectation = EXPECTATION) {
  const foreign = o.member?.foreign ?? {};
  const target = expectation === 'hidden'
    ? [{ row: 'member reads colleague\'s history: refused', expected: true, actual: [403, 404].includes(foreign.status) },
       { row: 'member reads colleague\'s history: no items', expected: false,
         actual: foreign.body != null && typeof foreign.body === 'object' && 'items' in foreign.body }]
    : [{ row: 'member reads colleague\'s history: history', expected: true, actual: isHistory(foreign) }];
  return [...target,
    { row: 'member reads own history', expected: true, actual: isHistory(o.member?.own) },
    { row: 'colleague reads own history', expected: true, actual: isHistory(o.colleague?.own) },
    { row: 'admin reader: owner of the colleague\'s task', expected: o.colleague?.id ?? null, actual: o.admin?.ownerId ?? null },
    { row: 'admin reader: member is not the owner', expected: true, actual: Boolean(o.member?.id) && o.admin?.ownerId !== o.member?.id }];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) => first(rows(o, expectation));
/** Pure verdict over the fixed rows. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API (member key, workspace owner key, admin reader key)';
  const row = { id: ID, status: 'inconclusive',
    persona: 'Workspace member',
    goal: 'A member sees the schedule history of their own scheduled task but never that of a colleague\'s task, so the colleague\'s runs, skips and holds stay private.',
    action: 'The workspace owner and a member each create a weekly task (schedule_cron) with their own key; the member reads GET /v1/tasks/{id}/schedule-occurrences of the owner\'s task, then of their own; the owner reads their own task\'s history; a separate admin key reads the owner\'s task; the Engine log is checked independently.',
    expected: '"GET /v1/tasks/{id}/schedule-occurrences | task:read, and the task must be visible to you | Schedule history of a task, newest first." (Routes); the refusal is HTTP 403 or 404 without items, the visible history is {items, next_before, next_before_id}.',
    ...doc.cite(20, '`GET /v1/tasks/{id}/schedule-occurrences` | `task:read`, and the task must be visible to you | Schedule history of a task, newest first.'),
    contract: 'features/QA-15-docs-reference-desktop-rules-schedules/spec.md AC-1, AC-3; design.md row J3' };
  await runJourney(row, async () => {
    const { key, reader, ownerId } = await journey.owner();
    const member = await journey.ok('/v1/identity/users', { key, method: 'POST', body: {
      email: 'qa-schedule-member@example.test', display_name: 'QA member with a weekly task', role: 'member' } }, [201]);
    const memberKey = (await journey.ok('/v1/identity/api-keys', { key, method: 'POST', body: {
      owner_kind: 'user', owner_id: member.id, name: 'QA member key' } }, [201])).plaintext_key;
    const task = async (ownerKey, name) => {
      const goal = name + ' | 1. Read the open invoices. 2. List the overdue ones.';
      const plan = { title: name, goal, cancelled: false, completion_step_id: null, steps: [{ id: 'list-overdue',
        label: 'List the overdue invoices', criterion: { kind: 'assessment', description: 'The overdue invoices are listed.', result: null },
        depends_on: [], evidence_ids: [], note: null, progress: 'open', next_action: null }] };
      return journey.ok('/v1/tasks', { key: ownerKey, method: 'POST', body: { name, goal, done_when: 'The overdue invoices are listed.',
        plan, bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false }, environment: 'dev',
        max_turns: 1, run_deadline_minutes: 60, schedule_cron: '0 7 * * 1' } }, [201]);
    };
    const theirs = await task(key, 'Weekly overdue invoices of the owner ' + randomUUID().slice(0, 6));
    const mine = await task(memberKey, 'Weekly overdue invoices of the member ' + randomUUID().slice(0, 6));
    const history = async (callerKey, taskId) => {
      const { status, result } = await journey.api('/v1/tasks/' + taskId + '/schedule-occurrences', { key: callerKey });
      return { status, body: result };
    };
    const foreign = await history(memberKey, theirs.id);
    const own = await history(memberKey, mine.id);
    const colleagueOwn = await history(key, theirs.id);
    const read = await journey.ok('/v1/tasks/' + theirs.id, { key: reader });
    const observed = { member: { id: member.id, taskId: mine.id, foreign, own },
      colleague: { id: ownerId, taskId: theirs.id, own: colleagueOwn },
      admin: { ownerId: read.owner_id ?? read.task?.owner_id ?? null, scheduleCron: read.schedule_cron ?? read.task?.schedule_cron ?? null } };
    row.observed = observed;
    row.outcome_readback = `member reads colleague's history: HTTP ${foreign.status} ${foreign.body?.code ?? ''}` +
      ` items=${foreign.body != null && typeof foreign.body === 'object' && 'items' in foreign.body}; member reads own: HTTP ${own.status}; colleague reads own: HTTP ${colleagueOwn.status}; ` +
      `admin reader: task owner is ${observed.admin.ownerId === ownerId ? 'the colleague' : observed.admin.ownerId}.`;
    const expectation = flipped() ? 'visible' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
