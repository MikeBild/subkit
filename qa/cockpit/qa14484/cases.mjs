// QA-14484: the pure verdicts of the three cockpit journeys. journey.mjs collects the observations
// (signed CLI, HTTP, Cockpit, the synthetic receiver and the read-only ledger query); these functions only
// judge them.
export const ids = [
  'app-operator-inspects-separate-deployments',
  'app-operator-restores-target-deployment-with-preview-continuity',
  'approval-delegate-existing-choice-gains-eligibility-after-role-change',
];

export const expected = [
  'For each app, the caller and the workflow match the HTTP data. Readiness and usage are attributed to the correct deployment.',
  'Only the target caller temporarily loses access. After the renewed approval the same caller returns the baseline result. The preview keeps working on its previous version.',
  'The approval first stays with the requester and, after the role change, names the saved delegate without the delegate being saved again.',
];

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Journey 1. `o.apps` holds one entry per deployment (production first, then preview):
 *  `fixture` what the journey deployed (id, workflow, bucket, limit, caller id the HTTP read-back named);
 *  `cli` the signed CLI's `apps show --json` (without app_users), its caller IDs and `users list --app` IDs;
 *  `http` GET /v1/apps/{id}; `budget` the app caller's own GET /v1/budget; `ledger` the committed rows of
 *  the read-only ledger query for this product; `cockpit` the Cockpit apps table row for this ID. */
export function judgeInspection(o) {
  const faults = [];
  for (const app of o.apps) {
    const f = app.fixture, name = f.id;
    if (!app.http) { faults.push(name + ': GET /v1/apps/' + name + ' did not answer'); continue; }
    if (!same(app.cli.show, app.http)) faults.push(name + ': the signed CLI app detail differs from HTTP');
    if (!same(app.cli.showCallers, app.cli.users) || !same(app.cli.users, [f.caller]))
      faults.push(name + ': the CLI callers ' + JSON.stringify(app.cli.users) + ' are not the HTTP caller ' + f.caller);
    if (app.http.users?.count !== 1) faults.push(name + ': HTTP counts ' + app.http.users?.count + ' callers');
    if (!same((app.http.workflows ?? []).map(row => row.id), [f.workflow])) faults.push(name + ': HTTP lists workflows ' + JSON.stringify((app.http.workflows ?? []).map(row => row.id)));
    const checks = app.http.checks ?? [];
    if (app.http.ready !== true || !checks.length || checks.some(check => !check.ok))
      faults.push(name + ': not ready, failing ' + JSON.stringify(checks.filter(check => !check.ok).map(check => check.key)));
    const today = app.http.budget_today ?? {};
    if (today.consumed !== 1 || today.reserved !== 0) faults.push(name + ': HTTP usage consumed=' + today.consumed + ' reserved=' + today.reserved + ', expected 1 and 0');
    if (app.budget?.http !== 200 || app.budget.usedToday !== 1 || app.budget.dailyLimit !== f.limit)
      faults.push(name + ': the caller budget answered HTTP ' + app.budget?.http + ' used ' + app.budget?.usedToday + ' of ' + app.budget?.dailyLimit + ', expected 1 of ' + f.limit);
    const rows = app.ledger ?? [];
    if (rows.length !== 1 || rows[0].bucket !== f.bucket || rows[0].state !== 'committed' || rows[0].principal_id !== f.caller)
      faults.push(name + ': the ledger holds ' + JSON.stringify(rows.map(row => [row.bucket, row.state, row.principal_id === f.caller])) + ', expected one committed unit in ' + f.bucket);
    if (!app.cockpit || app.cockpit.users !== '1' || app.cockpit.readiness !== 'Ready') faults.push(name + ': the Cockpit apps table shows ' + JSON.stringify(app.cockpit));
  }
  const [a, b] = o.apps;
  if (a?.fixture.id === b?.fixture.id) faults.push('both deployments have the same app ID');
  if (!a?.fixture.caller || a.fixture.caller === b?.fixture.caller) faults.push('the two apps share caller ' + a?.fixture.caller);
  return verdict(0, faults, o.apps.map(app => app.fixture.id + ': one caller, workflow ' + app.fixture.workflow.slice(0, 8) + ', ready, 1 of ' + app.fixture.limit + ' units in ' + app.fixture.bucket).join('; ') + '.');
}

/** Journey 2. Runs are `{completed, version, policy, caller}` (caller: the app user ID HTTP named afterwards),
 *  refusals `{http, code, receipt}` (receipt: whether the synthetic receiver saw the unit). */
export function judgeRestore(o) {
  const faults = [];
  const ran = (name, run, version, policy) => {
    if (!run?.completed || run.policy !== policy || (version && run.version !== version))
      faults.push(name + ' ' + (run?.completed ? 'returned ' + run.policy + ' on ' + run.version : 'did not complete' + (run?.http ? ' (HTTP ' + run.http + ' ' + (run.code ?? '') + ')' : '')));
  };
  const refused = (name, row, status) => {
    if (row?.http !== status || row.receipt) faults.push(name + ' answered HTTP ' + row?.http + ' ' + (row?.code ?? '') + (row?.receipt ? ' and reached the receiver' : '') + ', expected ' + status);
  };
  ran('the updated production run', o.updated, o.versions.current, 'updated');
  if (!(o.revocation.http >= 200 && o.revocation.http < 300)) faults.push('the Cockpit revocation answered HTTP ' + o.revocation.http);
  refused('the production caller after the revocation', o.afterRevoke, 403);
  ran('the preview during the revocation', o.preview.duringRevoke, o.versions.preview, 'preview');
  refused('the production caller after the configuration was removed', o.afterRemoval, 401);
  ran('the preview during the removal', o.preview.duringRemoval, o.versions.preview, 'preview');
  if (!o.versions.restored || o.versions.restored === o.versions.current || o.versions.restored === o.versions.original)
    faults.push('the CLI restore produced version ' + o.versions.restored + ' (current ' + o.versions.current + ', original ' + o.versions.original + ')');
  refused('the restored version before its approval', o.beforeApproval, 403);
  ran('the production caller after the renewed approval', o.final, o.versions.restored, 'baseline');
  if (!o.callers.initial || !same(o.callers.final, [o.callers.initial]) || o.final?.caller !== o.callers.initial)
    faults.push('the production caller changed from ' + o.callers.initial + ' to ' + JSON.stringify(o.callers.final));
  ran('the preview after the restore', o.preview.after, o.versions.preview, 'preview');
  if (o.counts.executions !== o.counts.receipts || o.counts.executions !== o.counts.ledger)
    faults.push(o.counts.executions + ' executions, ' + o.counts.receipts + ' receiver receipts and ' + o.counts.ledger + ' committed ledger units disagree');
  return verdict(1, faults, 'Production refused 403 after revocation and 401 without its configuration, then the restored version answered baseline for the same caller; preview answered on its version throughout; '
    + o.counts.executions + ' executions = ' + o.counts.receipts + ' receipts = ' + o.counts.ledger + ' ledger units.');
}

/** Journey 3. `before` and `after` are what the requester's setup (HTTP), the Cockpit warning and the
 *  attention list showed; `delegateView` the same approval in the delegate's own attention list. */
export function judgeDelegate(o) {
  const faults = [];
  if (o.saveHttp !== 200) faults.push('saving the delegate in the Cockpit answered HTTP ' + o.saveHttp);
  if (o.before.settings?.user_id !== o.delegate || o.before.settings?.can_approve !== false)
    faults.push('before the role change the setup names ' + o.before.settings?.user_id + ' can_approve=' + o.before.settings?.can_approve);
  if (!o.before.attention) faults.push('the requester has no open approval before the role change');
  else if (o.before.attention.waiting_on !== null) faults.push('before the role change the approval waits on ' + JSON.stringify(o.before.attention.waiting_on));
  if (o.roleHttp !== 200 || o.delegateRole !== 'member') faults.push('the role change answered HTTP ' + o.roleHttp + ' and the delegate is ' + o.delegateRole);
  if (o.after.settings?.updated_at !== o.before.settings?.updated_at) faults.push('the saved delegate was saved again');
  if (o.after.settings?.user_id !== o.delegate || o.after.settings?.can_approve !== true)
    faults.push('after the role change the setup names ' + o.after.settings?.user_id + ' can_approve=' + o.after.settings?.can_approve);
  if (o.after.warningVisible) faults.push('the Cockpit still warns that the delegate cannot approve');
  if (!o.after.attention || o.after.attention.id !== o.before.attention?.id) faults.push('the requester no longer sees the same approval');
  else if (o.after.attention.waiting_on?.user_id !== o.delegate) faults.push('after the role change the approval waits on ' + JSON.stringify(o.after.attention.waiting_on));
  if (o.after.delegateView?.id !== o.before.attention?.id) faults.push('the delegate does not see the same approval');
  return verdict(2, faults, 'The approval stayed with the requester (waiting_on null) and named the saved delegate after the promotion; setup timestamp unchanged.');
}
