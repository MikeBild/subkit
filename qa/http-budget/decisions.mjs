import { isDeepStrictEqual } from 'node:util';
// Pure receipt and scheduling decisions; the clock and observations are inputs.
export function marquesasWindow(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Marquesas', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map(part => [part.type, part.value]));
  const localDay = `${parts.year}-${parts.month}-${parts.day}`;
  if (localDay !== now.toISOString().slice(0, 10)) return {status: 'ready'};
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return {status: 'blocked', nextWindow: next.toISOString()};
}

export function budgetReceipt(ids, observation) {
  return {cases: ids.map(id => {
    const row = observation?.journeys?.find(row => row.id === id);
    if (!row) return {id, status: 'inconclusive', actual: 'No completed observation'};
    if (row.status === 'passed' && (!Array.isArray(observation.missing) || observation.missing.length))
      return {id, status: 'inconclusive', actual: 'Engine HTTP correlation incomplete'};
    return {...row, evidence: ['result.json', 'runtime.jsonl', 'engine-http.jsonl']};
  })};
}

export function retryAfterMatches(header, resetsAt, before, after) {
  if (typeof header !== 'string' || !/^[1-9][0-9]*$/.test(header)) return false;
  const seconds = Number(header);
  const reset = Date.parse(resetsAt);
  return Number.isSafeInteger(seconds) && Number.isFinite(reset) &&
    seconds >= Math.max(1, Math.ceil((reset - after) / 1000)) &&
    seconds <= Math.max(1, Math.ceil((reset - before) / 1000));
}

// Compare each request with the immediately preceding independent readbacks.
export function requestEffectsMatch(before, after, executionId) {
  for (const history of [before.history, after.history]) {
    if (new Set(history.map(row => row.id)).size !== history.length) return false;
  }
  const delta = executionId === null ? 0 : 1;
  if (after.usage !== before.usage + delta || after.receiver !== before.receiver + delta ||
      after.history.length !== before.history.length + delta) return false;
  if (!before.history.every(row => after.history.some(item => item.id === row.id && item.status === row.status))) return false;
  return executionId === null || (!before.history.some(row => row.id === executionId) &&
    after.history.some(row => row.id === executionId && row.status === 'succeeded'));
}

export function budgetMatches(budget, used) {
  return budget?.limit === 1 && budget.used === used;
}

export function failedHistoryMatches(history, ids) {
  return history.length === ids.length &&
    ids.every(id => history.filter(row => row.id === id && row.status === 'failed').length === 1);
}

export function exhaustedBudgetUnchanged(before, after) {
  return budgetMatches(before, 1) && budgetMatches(after, 1) &&
    isDeepStrictEqual(before.raw, after.raw);
}

export function failedRefusalHistoryMatches(before, after, ids) {
  return new Set(ids).size === ids.length &&
    failedHistoryMatches(before, ids) && failedHistoryMatches(after, ids);
}
