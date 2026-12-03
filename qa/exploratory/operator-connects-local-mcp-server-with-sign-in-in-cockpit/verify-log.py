"""Engine-log check for QA-11 operator-connects-local-mcp-server-with-sign-in-in-cockpit (copied from
operator-connects-local-services-in-cockpit, adapted from
qa/exploratory/branding-wordmark-name-visible/verify-log.py).

Every HTTP call claimed in attempt.json (journey requests and the Cockpit's /v1 requests) must
appear in the Engine log inside the run window with the claimed method, path and status, and every
Cockpit "Test connection" must have its own `connector.invoked` audit entry for that connector.
A missing entry turns a passed or failed verdict into inconclusive, because then the outcome is not
confirmed by the Engine. A connector creation in the log that the journey did not claim is
missing confirmation as well. Writes result.json.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'lib'))
from assertion_proof import assertion_proof


def engine_events(lines, started, finished):
    events, audits = [], []
    for line in lines:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict) or not started <= event.get('ts', '') <= finished:
            continue
        if 'status' not in event and 'status_code' in event:
            event['status'] = event['status_code']
        if event.get('action') == 'request.completed':
            events.append({k: event[k] for k in ('ts', 'module', 'action', 'method', 'path', 'status', 'trace_id') if k in event})
        elif event.get('action') == 'connector.invoked':
            audits.append({k: event.get(k) for k in ('ts', 'action', 'resource_id', 'result', 'reason')})
    return events, audits


def missing_calls(claimed, events):
    remaining = list(events)
    missing = []
    for call in claimed:
        key = call['method'], call['path'], call['status']
        for index, event in enumerate(remaining):
            if (event.get('method'), event.get('path'), event.get('status')) == key:
                remaining.pop(index)
                break
        else:
            missing.append(list(key))
    return missing, remaining


def is_create(method, path):
    return method == 'POST' and path.rstrip('/').endswith('/v1/connectors')


def unclaimed_creates(claimed, events):
    """Connector creations in the Engine log that the journey did not claim (must be none)."""
    claimed_count = sum(1 for c in claimed if is_create(c['method'], c['path']) and c['status'] == 201)
    logged = [e for e in events if is_create(e.get('method'), e.get('path', '')) and e.get('status') == 201]
    return logged[claimed_count:]


def missing_invocations(tests, audits):
    seen = {a['resource_id'] for a in audits if a.get('result') == 'success'}
    return [t['connector_id'] for t in tests if t.get('ok') is True and t.get('connector_id') not in seen]


def main(source, output):
    receipt = json.loads((output / 'attempt.json').read_text())
    events, audits = engine_events(source.read_text(errors='replace').splitlines(), receipt['started'], receipt['finished'])
    (output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events + audits))
    missing, remaining = missing_calls(receipt['http'], events)
    missing += [['connector.invoked', connector] for connector in missing_invocations(receipt.get('cockpit_tests', []), audits)]
    extra = unclaimed_creates(receipt['http'], events)
    missing += [['unclaimed connector creation', e.get('path')] for e in extra]
    receipt['engine_log_missing'] = missing
    receipt['engine_log_unclaimed'] = [e for e in remaining if e.get('path') != '/ready']
    receipt['engine_log_connector_invocations'] = audits
    verdict = receipt['verdict_before_log_check']
    if missing and verdict in ('passed', 'failed'):
        verdict = 'inconclusive'
    for attempt in receipt['attempts']:
        attempt['source_proof'] = assertion_proof(HERE / 'decide.mjs', '[`C-6 ', output)
        attempt['status'] = verdict
    receipt['status'] = verdict
    (output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'status': verdict, 'missing': len(missing), 'claimed': len(receipt['http']),
                      'connector_invocations': len(audits)}))


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
