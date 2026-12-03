"""Engine-log check for QA-2 (adapted from
qa/exploratory/api-caller-keeps-unicode-idempotency-key-at-openapi-length-limit/verify-log.py).

Every HTTP call claimed in attempt.json (journey requests, the CLI's requests are claimed through
the branding reads and writes they cause, and the Cockpit's /v1 requests) must appear in the Engine
log inside the run window with the claimed method, path and status. A missing call turns a passed
or failed verdict into inconclusive, because then the outcome is not confirmed by the Engine (AC-3).
Requests the log holds beyond the claimed ones (static Cockpit assets, CLI calls) are listed, not
judged. Writes result.json.
"""
import json
import sys
from pathlib import Path

source, output = map(Path, sys.argv[1:])
receipt = json.loads((output / 'attempt.json').read_text())
events = []
for line in source.read_text(errors='replace').splitlines():
    try:
        event = json.loads(line)
    except json.JSONDecodeError:
        continue
    if not isinstance(event, dict) or not receipt['started'] <= event.get('ts', '') <= receipt['finished']:
        continue
    if 'status' not in event and 'status_code' in event:
        event['status'] = event['status_code']
    if event.get('action') == 'request.completed':
        events.append({k: event[k] for k in ('ts', 'module', 'action', 'method', 'path', 'status', 'trace_id') if k in event})
(output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
remaining = list(events)
missing = []
for call in receipt['http']:
    key = call['method'], call['path'], call['status']
    for index, event in enumerate(remaining):
        if (event.get('method'), event.get('path'), event.get('status')) == key:
            remaining.pop(index)
            break
    else:
        missing.append(list(key))
branding_writes = [e for e in events if e.get('method') == 'PUT' and e.get('path') == '/v1/tenant/branding']
if receipt.get('cli') and not branding_writes:
    missing.append(['PUT', '/v1/tenant/branding', 'CLI branding update'])
receipt['engine_log_missing'] = missing
receipt['engine_log_unclaimed'] = [e for e in remaining if e.get('path') != '/ready']
receipt['engine_log_branding_writes'] = branding_writes
verdict = receipt['verdict_before_log_check']
if missing and verdict in ('passed', 'failed'):
    verdict = 'inconclusive'
for attempt in receipt['attempts']:
    attempt['status'] = verdict
receipt['status'] = verdict
(output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({'status': verdict, 'missing': len(missing), 'claimed': len(receipt['http']),
                  'branding_writes': len(branding_writes)}))
