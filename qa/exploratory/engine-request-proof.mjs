import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

export function writeEngineRequestProof(output, startedAt, expectedRequests, privateLog = 'engine.private.log') {
  const finishedAt = Date.now();
  const journal = readFileSync(privateLog, 'utf8').split('\n').flatMap(line => {
    let event;
    try { event = JSON.parse(line); } catch { return []; }
    const timestamp = Date.parse(event.ts);
    if (!Number.isFinite(timestamp) || timestamp < startedAt || timestamp > finishedAt) return [];
    return event.module === 'http' && event.action === 'request.completed' ? [event] : [];
  });
  const evidence = expectedRequests.flatMap(({ method, path, status, execution, traceId, count = 1 }) => {
    const matches = journal.filter(row => row.method === method && row.path === path &&
      row.status === status && (!traceId || row.trace_id === traceId));
    assert.ok(matches.length >= count, 'Missing in-window engine request: ' + method + ' ' + path + ' ' + status);
    return matches.map(row => ({ timestamp: row.ts, method, path, status, execution,
      trace_id: row.trace_id ?? null }));
  });
  evidence.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  writeFileSync(output + '/engine-requests.jsonl', evidence.map(row => JSON.stringify(row)).join('\n') + '\n');
}
