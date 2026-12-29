// QA-14508 notification channel journey over HTTP. `exercise` does I/O only through injected ports and records
// what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.request(path, {as, method, body})  HTTP as "operator" (the member who manages the destination and its rule)
//                                            or "reader" (a second, independent member); never throws: {status, body}
export const ids = ['engine-http-channel-protects-destination-with-rule'];
export const expected = [
  'A referenced destination cannot be removed; once its rule is removed the destination can be deleted.',
];

const route = '/v1/notifications';
export const WORKSPACE = 'qa14508-synthetic-workspace';
const show = value => JSON.stringify(value);
const same = (left, right) => show(left) === show(right);

// ---- 1. A destination targeted by a rule is protected until the rule is gone ----

async function protectedDestination(ports) {
  const operator = (path, options = {}) => ports.request(path, { ...options, as: 'operator' });
  const read = async (kind, id) => {
    const reply = await ports.request(`${route}/${kind}`, { as: 'reader' });
    return { status: reply.status, record: reply.body?.items?.find(item => item.id === id) ?? null };
  };
  const created = await operator(`${route}/channels`, { method: 'POST', body: { platform: 'slack', workspace_id: WORKSPACE, channel_id: 'qa14508-protected-destination' } });
  if (created.status !== 201) throw new Error(`POST ${route}/channels answered HTTP ${created.status} ${created.body?.code ?? ''}`);
  const channel = created.body;
  const ruled = await operator(`${route}/rules`, { method: 'POST', body: { name: 'qa14508 keeps its destination', event_pattern: 'execution.failed',
    target_workspace_id: channel.workspace_id, target_channel_id: channel.channel_id } });
  if (ruled.status !== 201) throw new Error(`POST ${route}/rules answered HTTP ${ruled.status} ${ruled.body?.code ?? ''}`);
  const rule = ruled.body;
  const refused = await operator(`${route}/channels/${channel.id}`, { method: 'DELETE' });
  const afterRefusal = { channel: await read('channels', channel.id), rule: await read('rules', rule.id) };
  const ruleRemoved = await operator(`${route}/rules/${rule.id}`, { method: 'DELETE' });
  const afterRuleRemoval = { rule: await read('rules', rule.id), channel: await read('channels', channel.id) };
  const removed = await operator(`${route}/channels/${channel.id}`, { method: 'DELETE' });
  const afterRemoval = { channel: await read('channels', channel.id) };
  return {
    channel, rule,
    refused: { status: refused.status, code: refused.body?.code ?? null, message: refused.body?.message ?? null },
    afterRefusal,
    ruleRemoved: { status: ruleRemoved.status },
    afterRuleRemoval,
    removed: { status: removed.status, body: removed.body },
    afterRemoval,
  };
}

function verdictOfProtectedDestination({ channel, rule, refused, afterRefusal, ruleRemoved, afterRuleRemoval, removed, afterRemoval }) {
  const problems = [];
  // OpenAPI: DELETE /v1/notifications/channels/{id} answers 409 "Channel still targeted by notification rules".
  if (refused.status !== 409) problems.push(`deleting the destination its rule targets answered HTTP ${refused.status} ${show(refused.code)} instead of 409`);
  if (afterRefusal.channel.status !== 200) problems.push(`the reader's channel list answered HTTP ${afterRefusal.channel.status} after the refused delete`);
  else if (!afterRefusal.channel.record) problems.push('the reader no longer finds the destination after the refused delete');
  else if (!same(afterRefusal.channel.record, channel)) problems.push(`the reader sees the destination changed after the refused delete: ${show(afterRefusal.channel.record)}`);
  if (afterRefusal.rule.status !== 200) problems.push(`the reader's rule list answered HTTP ${afterRefusal.rule.status} after the refused delete`);
  else if (!same(afterRefusal.rule.record, rule)) problems.push(`the reader sees the rule ${afterRefusal.rule.record ? 'changed' : 'gone'} after the refused delete`);
  if (ruleRemoved.status < 200 || ruleRemoved.status > 299) return [...problems, `deleting the rule answered HTTP ${ruleRemoved.status}`];
  if (afterRuleRemoval.rule.status !== 200 || afterRuleRemoval.rule.record) problems.push('the reader still finds the rule after it was deleted');
  if (afterRuleRemoval.channel.status !== 200 || !afterRuleRemoval.channel.record) problems.push('the reader no longer finds the destination after only its rule was deleted');
  if (removed.status !== 200) problems.push(`deleting the destination without a rule answered HTTP ${removed.status} ${show(removed.body?.code ?? null)} instead of 200`);
  else if (removed.body?.deleted !== true) problems.push(`deleting the destination answered ${show(removed.body)} instead of deleted: true`);
  if (afterRemoval.channel.status !== 200) problems.push(`the reader's channel list answered HTTP ${afterRemoval.channel.status} after the delete`);
  else if (afterRemoval.channel.record) problems.push('the reader still finds the destination after it was deleted');
  return problems;
}

export async function exercise(index, ports) {
  return [protectedDestination][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfProtectedDestination][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
