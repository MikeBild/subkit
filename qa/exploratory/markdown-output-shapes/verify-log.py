import json
import sys
from pathlib import Path

source, output = map(Path, sys.argv[1:])
receipt = json.loads((output / 'attempt.json').read_text())
events = []
for line in source.read_text().splitlines():
    try:
        event = json.loads(line)
    except json.JSONDecodeError:
        continue
    if not receipt['started'] <= event.get('ts', '') <= receipt['finished']:
        continue
    if event.get('action') == 'request.completed' or event.get('execution_id'):
        events.append({k: event[k] for k in (
            'ts', 'module', 'action', 'method', 'path', 'status', 'trace_id', 'execution_id'
        ) if k in event})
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
        missing.append(key)
for execution_id in receipt.get('executions', []):
    if not any(e.get('execution_id') == execution_id for e in events):
        missing.append(('execution_id', execution_id))
unexpected = [
    event for event in remaining
    if event.get('action') == 'request.completed' and event.get('path') != '/ready'
]
receipt['engine_log_missing'] = missing
receipt['engine_log_unexpected'] = unexpected
receipt['status'] = 'inconclusive' if missing or unexpected else receipt['verdict_before_log_check']
(output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
