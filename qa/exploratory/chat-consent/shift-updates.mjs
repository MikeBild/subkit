import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

export async function shiftUpdates({owner, base, results, notes, ruleList, until, pause, shot, settings, member, stage}) {
  const allow = owner.getByRole('button', {name: 'Allow once', exact: true}).first();
  const save = owner.getByRole('button', {name: 'Save as rule', exact: true}).first();
  const card = () => owner.getByTestId(/^chat-(message-[0-9]+-)?approval$/).filter({visible: true}).first();
  assert.match(member.id, /^[0-9a-f-]{36}$/);
  const readSql = statement => JSON.parse(execFileSync('docker', ['exec', '-i', process.env.QA_CONSENT_POSTGRES,
    'psql', '-X', '-qAt', '-U', 'subkit', '-d', 'subkit', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + statement + '\nROLLBACK;', encoding: 'utf8'}));
  const ledger = [];
  results.shift = { turns: [], ledger };
  async function post(label, kind, color, decision) {
    stage(label);
    const text = 'Cedar ' + kind + ' shift update ' + color;
    const row = {label, text, before: notes(), decision};
    results.shift.turns.push(row);
    await owner.goto(base + '/cockpit/chat/new');
    await owner.getByTestId('chat-composer-input').fill('Please create a note in Cedar Notes with the text ' + text + '.');
    await owner.getByTestId('chat-composer-submit').click();
    await owner.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
    const conversation = new URL(owner.url()).pathname.split('/').at(-1);
    assert.match(conversation, /^[0-9a-f-]{36}$/);
    const link = owner.getByRole('link', {name: 'Open rules', exact: true}).last();
    await allow.or(link).first().waitFor({timeout: 18000});
    row.asked = await allow.isVisible();
    if (row.asked) {
      row.visible = await card().innerText();
      assert.match(row.visible, new RegExp(text));
      assert.deepEqual(notes(), ledger);
      await shot(owner, label);
      await owner.getByRole('button', {name: decision === 'allow' ? 'Allow once' : 'Decline', exact: true})
        .first().click();
    } else {
      row.reason = await owner.getByText(/per your rule/i).last().innerText();
      row.openRules = true;
      await shot(owner, label);
    }
    if ((row.asked && decision === 'allow') || !row.asked) {
      ledger.push({id: ledger.length + 1, text});
      await until(notes, entries => entries.length >= ledger.length);
    }
    await pause(650);
    row.after = notes();
    assert.deepEqual(row.after, ledger);
    row.policy = readSql(`SELECT coalesce(jsonb_agg(t),'[]') FROM (
      SELECT outcome, confirmation_data#>>'{policy,ask_reason}' AS ask_reason,
        confirmation_data#>>'{policy,rule}' AS rule,
        approved_by_user_id='${member.id}' AS member_actor
      FROM conversation_tool_calls WHERE conversation_id='${conversation}' AND tool='call_connector'
      ORDER BY created_at
    ) t;`);
    row.status = (decision === 'allow' && row.asked) || (decision === 'covered' && !row.asked) ||
      (decision === 'changed' && row.asked && /rule covers a different text/i.test(row.visible))
      ? 'passed' : 'failed';
  }
  async function offer(label, operation, content) {
    stage(label);
    const offered = await until(() => ruleList('offered'), rules => rules.some(rule => rule.operation === operation));
    const rule = offered.find(rule => rule.operation === operation);
    await save.waitFor();
    const testId = await save.getAttribute('data-testid');
    assert.match(testId, /-save$/);
    const scope = owner.getByTestId(testId.slice(0, -5));
    const visible = await scope.innerText({timeout: 7000});
    results.shift[label] = {rule, visible};
    assert.match(visible, /Scope/);
    assert.match(visible, /Cedar Notes/i);
    assert.equal(rule.approvals_count, 2);
    assert.equal(rule.content_class, content);
    assert.deepEqual(rule.recipients, []);
    await shot(owner, label);
    await save.click();
    const active = await until(ruleList, rules => rules.some(item => item.id === rule.id && item.state === 'active'));
    return active.find(item => item.id === rule.id);
  }

  await post('fixed-once-1', 'fixed', 'amber', 'allow');
  assert.equal((await ruleList('offered')).length, 0);
  await post('fixed-once-2', 'fixed', 'amber', 'allow');
  const fixed = await offer('fixed-scope', 'POST /notes', 'same_content');
  await post('fixed-third', 'fixed', 'amber', 'covered');
  await post('fixed-changed', 'fixed', 'blue', 'changed');
  await post('variable-once-1', 'variable', 'amber', 'allow');
  await post('variable-once-2', 'variable', 'blue', 'allow');
  const variable = await offer('variable-scope', 'POST /records', 'person_given');
  await post('variable-third', 'variable', 'green', 'covered');

  stage('renew one personal rule in Cockpit');
  await settings();
  const renew = owner.getByTestId('settings-rule-renew').first();
  const panel = renew.locator('xpath=ancestor::*[@data-rule-state][1]');
  const before = await ruleList();
  const response = owner.waitForResponse(r => r.request().method() === 'POST' &&
    /\/v1\/approval-rules\/[a-f0-9-]{36}\/renew$/.test(new URL(r.url()).pathname));
  await shot(owner, 'renew-before');
  await renew.click();
  const renewed = await response;
  assert.equal(renewed.status(), 200);
  const id = new URL(renewed.url()).pathname.split('/').at(-2);
  assert.ok([fixed.id, variable.id].includes(id));
  const previous = before.find(item => item.id === id);
  const updated = (await ruleList()).find(item => item.id === id);
  assert.ok(Date.parse(updated.expires_at) > Date.parse(previous.expires_at));
  const days = (Date.parse(updated.expires_at) - Date.now()) / 86400000;
  assert.ok(days > 89.99 && days <= 90.01);
  await owner.reload();
  await panel.waitFor();
  const persisted = (await ruleList()).find(item => item.id === id);
  assert.equal(persisted.expires_at, updated.expires_at);
  await shot(owner, 'renew-after');
  assert.match(id, /^[0-9a-f-]{36}$/);
  const query = `SELECT coalesce(jsonb_agg(t),'[]') FROM (
    SELECT action, actor_id='${member.id}' AS member_actor FROM audit_log
    WHERE action LIKE 'tool_approval_rule.%' ORDER BY ts
  ) t;`;
  const audit = readSql(query);
  results.shift.renewal = {http: renewed.status(), previous, updated, persistedExpiry: persisted.expires_at, audit};
  assert.equal(audit.filter(item => item.action === 'tool_approval_rule.renewed' && item.member_actor).length, 1);
  assert.equal(audit.filter(item => item.action === 'tool_approval_rule.created' && item.member_actor).length, 2);
  assert.deepEqual(notes(), ledger);
  return results.shift.turns.every(row => row.status === 'passed');
}
