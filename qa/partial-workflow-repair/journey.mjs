import assert from 'node:assert/strict';

const original = ['return { count: 7 };', 'return { count: 11 };'];
const repaired = ['return { count: 17 };', 'return { count: 21 };'];
const patches = repaired.map((value, index) => ({op: 'replace', path: '/steps/' + index + '/expression', value}));

export const repairPrompt = {
  kind: 'partial_diff_approval',
  question: 'Which notice count repairs should be applied?',
  diffs: [
    {label: 'Change first notice count', preview: '7 → 17'},
    {label: 'Change second notice count', preview: '11 → 21'},
  ],
  commit_intent: {kind: 'apply_workflow_patch', payload: {patches}, description: 'Repair two synthetic counts.'},
};

export async function checkPartialRepair({api, login, owner, report, reviewer, base}) {
  const workflow = await api('/v1/workflows', {method: 'POST', expect: 201, body: {
    name: 'Synthetic count repair', slug: 'synthetic-count-repair',
    steps: original.map((expression, index) => ({
      id: 'count_' + index, kind: 'transform', language: 'javascript', expression,
    })),
  }});
  const opened = await api('/v1/conversations', {method: 'POST', expect: 201, page: reviewer, body: {
    workflow_id: workflow.id, title: 'Synthetic repair review', playbook_mode: 'off',
    initial_message: 'QA partial workflow repair: offer each count repair for individual review.',
  }});
  report.opened = {status: opened.status, awaiting: Boolean(opened.pending_elicitation_id),
    eventTypes: opened.events?.map(event => event.type)};
  assert.ok(opened.pending_elicitation_id, 'model fixture must produce a real approval prompt');
  const path = '/v1/conversations/' + opened.conversation.id;
  const draftExpressions = detail => detail.draft?.workflow?.steps?.map(step => step.expression);
  await reviewer.context().close();
  const reopened = await login(owner);
  await reopened.goto(new URL('/cockpit/chat/' + opened.conversation.id, base).href);
  const before = await api(path, {page: reopened});
  report.before = draftExpressions(before);
  report.pendingPrompt = before.resume_summary?.pending_approval?.prompt ?? null;
  assert.deepEqual(report.before, original);
  const responsePath = path + '/cards/' + opened.pending_elicitation_id + '/act';
  if (process.env.QA_PARTIAL_REPAIR_INVALID_ANSWER === '1') {
    report.expected = 'A response marked partial with no selected indices is rejected and applies no edits. The reopened prompt still accepts an explicit selection.';
    const answer = {action: 'answer', output: {confirmed: true, partial: true}};
    const malformed = await api(responsePath, {page: reopened, method: 'POST', expect: null, body: answer});
    report.malformed = {request: answer, http: report.observations.at(-1).http, code: malformed?.code,
      after: draftExpressions(await api(path))};
    report.publishedVersionUnchanged = (await api('/v1/workflows/' + workflow.id)).current_version_id === workflow.current_version_id;
    if (JSON.stringify(report.malformed.after) !== JSON.stringify(original)) {
      report.status = 'failed';
      return;
    }
    assert.equal(report.malformed.http, 422);
  }
  const result = await api(responsePath, {page: reopened, method: 'POST', body: {
    action: 'answer', output: {confirmed: true, partial: true, approved_indices: [1]},
  }});
  report.submitted = {status: result.outcome?.status, selected: [1], eventTypes: result.outcome?.events?.map(event => event.type)};
  const after = await api(path);
  report.after = draftExpressions(after);
  report.persistedWorkflowVersion = (await api('/v1/workflows/' + workflow.id)).current_version_id;
  report.workingDraftChanged = JSON.stringify(report.before) !== JSON.stringify(report.after);
  const expected = [original[0], repaired[1]];
  if (JSON.stringify(report.after) === JSON.stringify(expected)
      && report.persistedWorkflowVersion === workflow.current_version_id) report.status = 'passed';
  else if (Array.isArray(report.after)) report.status = 'failed';
}
