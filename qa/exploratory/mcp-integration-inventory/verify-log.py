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
calls = list(receipt['http'])
# Older drivers include MCP receipts in the joint HTTP list already.
if not any(call['path'] == '/mcp' for call in calls):
    calls.extend(dict(method='POST', path='/mcp', status=row['http'], traceId=row['traceId'])
                 for row in receipt.get('mcp', []))
for call in calls:
    key = call['method'], call['path'], call['status']
    for index, event in enumerate(remaining):
        trace = call.get('traceId')
        matches_trace = trace and event.get('trace_id') == trace
        # The Cockpit document shell does not expose an x-trace-id response header.
        matches_document = (not trace and call.get('surface') == 'Cockpit document'
                            and event.get('ts', '') <= call['at'])
        if (event.get('method'), event.get('path'), event.get('status')) == key and (matches_trace or matches_document):
            remaining.pop(index)
            break
    else:
        missing.append(key)
for row in receipt['attempts']:
    if execution_id := row.get('execution_id'):
        if not any(e.get('execution_id') == execution_id for e in events):
            missing.append(('execution_id', execution_id))
receipt['engine_log_missing'] = missing
receipt['status'] = 'inconclusive' if missing else receipt['verdict_before_log_check']
(output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
