export const stepHeader = 'x-qa-monthly-step';

export function observeRequest(counts, unmarked, name, marker, at) {
  if (marker === name) counts[name]++;
  else unmarked.push({name, at, absent: marker === undefined});
}

export function scanEvidence(unmarked, log, tenant) {
  if (!unmarked.length) return {matched: true, requests: 0};
  const rejected = {matched: false, requests: unmarked.length};
  if (unmarked.length !== 3 || !unmarked.every(item => item.absent) ||
      unmarked.map(item => item.name).sort().join(',') !== 'control,finished,prepare') return rejected;
  let start;
  for (const line of log.split('\n')) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry?.tenant_id !== tenant || entry.module !== 'scheduler') continue;
    if (entry.action === 'endpoint_contract_scan.started') start = entry;
    if (entry.action !== 'endpoint_contract_scan.completed') continue;
    if (start?.operation_count === 3 && entry.probed === 3 && entry.flagged === 0 &&
        unmarked.every(item => Date.parse(start.ts) <= item.at && item.at <= Date.parse(entry.ts))) {
      return {matched: true, requests: 3, probed: entry.probed, flagged: entry.flagged,
        from: start.ts, to: entry.ts, observations: unmarked};
    }
    start = undefined;
  }
  return rejected;
}
