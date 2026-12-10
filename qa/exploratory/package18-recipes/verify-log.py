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
for row in receipt['attempts']:
    if execution_id := row.get('execution_id'):
        if not any(e.get('execution_id') == execution_id for e in events):
            missing.append(('execution_id', execution_id))
receipt['engine_log_missing'] = missing
receipt['status'] = 'inconclusive' if missing else receipt['verdict_before_log_check']
# Each invocation runs one recipe. Keep its individual executions in the receipt,
# including both sides of the revoked-token and stale-filing checks.
spec = receipt.get('expected')
case_id = spec.get('caseId') if isinstance(spec, dict) else None
if case_id:
    variants = [row['variant'] for row in receipt['attempts']]
    if receipt['status'] == 'passed':
        if spec['recipe'] == 'sec-filing-to-markdown':
            required = ['stale-filing', 'fresh-filing']
        elif spec['auth'] == 'bearer':
            required = ['explicit-bind-and-selector']
            if spec.get('verifyRevoked'):
                required.append('revoked-token')
        else:
            required = ['shipped']
        if variants != required or not all(row.get('execution_id') for row in receipt['attempts']):
            raise ValueError(f'{case_id} is missing the required execution evidence')
    receipt['attempts'].append({
        'id': case_id,
        'status': receipt['status'],
        'actual': receipt.get('setup_diagnostic') or ', '.join(variants),
        'evidence': ['result.json', 'engine.jsonl'],
    })
(output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
