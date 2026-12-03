"""Engine-log check for QA-1 (adapted from qa/exploratory/execution-origin/verify-log.py).

Every HTTP call claimed in attempt.json must appear in the Engine log inside the run window, and
the log must name exactly the claimed executions: a replay or the rejected 201-code-point key
that started a second execution makes the attempt fail (AC-3, AC-4).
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
    if event.get('action') == 'request.completed' or event.get('execution_id'):
        events.append({k: event[k] for k in (
            'ts', 'module', 'action', 'method', 'path', 'status', 'trace_id', 'execution_id'
        ) if k in event})
(output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
remaining = [e for e in events if e.get('action') == 'request.completed']
missing = []
for call in receipt['http']:
    key = call['method'], call['path'], call['status']
    for index, event in enumerate(remaining):
        if (event.get('method'), event.get('path'), event.get('status')) == key:
            remaining.pop(index)
            break
    else:
        missing.append(list(key))
claimed = set(receipt.get('executions', []))
logged = {e['execution_id'] for e in events if e.get('execution_id')}
for execution_id in sorted(claimed - logged):
    missing.append(['execution_id', execution_id])
second_executions = sorted(logged - claimed)
unexpected = [event for event in remaining if event.get('path') != '/ready']
receipt['engine_log_missing'] = missing
receipt['engine_log_unexpected'] = unexpected
receipt['engine_log_executions'] = sorted(logged)
receipt['engine_log_second_executions'] = second_executions
verdict = receipt['verdict_before_log_check']
if second_executions:
    verdict = 'failed'
elif missing or unexpected:
    verdict = 'inconclusive'
for attempt in receipt['attempts']:
    if attempt['status'] == 'passed' and verdict != 'passed':
        attempt['status'] = verdict
receipt['status'] = verdict
(output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({'status': verdict, 'missing': len(missing), 'unexpected': len(unexpected),
                  'executions': sorted(logged)}))
