"""Shared Engine-log check for launchers built on qa/lib/launcher.sh (QA-5, from the QA-1 check).

  python3 qa/lib/verify-log.py <engine log> <results dir>

Reads <results>/attempt.json (http calls, claimed executions, attempts, started/finished) and writes
result.json. Every claimed HTTP call must appear in the Engine log inside the run window, and the
log must name exactly the claimed executions. An execution the journey did not claim (for example
one started by a refused token) fails the attempt; a missing or unexpected call makes it inconclusive.
"""
import json
import re
import sys
from pathlib import Path


REDACTED = re.compile(r'\*\*\*REDACTED:[a-z_-]+\*\*\*')


def same_path(claimed, logged):
    """The logged path equals the claimed one, where the Engine log's redaction marker (for example an asset
    file name that looks like a token) stands for any text inside one path segment."""
    if not isinstance(logged, str) or not REDACTED.search(logged):
        return claimed == logged
    pattern = '[^/]+'.join(re.escape(part) for part in REDACTED.split(logged))
    return re.fullmatch(pattern, claimed or '') is not None


def check(lines, receipt):
    events = []
    for line in lines:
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
                'ts', 'module', 'action', 'method', 'path', 'status', 'trace_id', 'execution_id') if k in event})
    remaining = [e for e in events if e.get('action') == 'request.completed']
    missing = []
    for call in receipt['http']:
        key = call['method'], call['path'], call['status']
        for index, event in enumerate(remaining):
            if (event.get('method'), event.get('status')) == (key[0], key[2]) and same_path(key[1], event.get('path')):
                remaining.pop(index)
                break
        else:
            missing.append(list(key))
    claimed = set(receipt.get('executions', []))
    logged = {e['execution_id'] for e in events if e.get('execution_id')}
    missing += [['execution_id', execution_id] for execution_id in sorted(claimed - logged)]
    second = sorted(logged - claimed)
    unexpected = [event for event in remaining if event.get('path') != '/ready']
    verdict = receipt['verdict_before_log_check']
    if second:
        verdict = 'failed'
    elif missing or unexpected:
        verdict = 'inconclusive'
    receipt.update(engine_log_missing=missing, engine_log_unexpected=unexpected,
                   engine_log_executions=sorted(logged), engine_log_second_executions=second, status=verdict)
    for attempt in receipt['attempts']:
        if attempt['status'] == 'passed' and verdict != 'passed':
            attempt['status'] = verdict
    return receipt, events


if __name__ == '__main__':
    source, output = map(Path, sys.argv[1:])
    receipt, events = check(source.read_text(errors='replace').splitlines(),
                            json.loads((output / 'attempt.json').read_text()))
    (output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
    (output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'status': receipt['status'], 'missing': len(receipt['engine_log_missing']),
                      'unexpected': len(receipt['engine_log_unexpected']), 'executions': receipt['engine_log_executions']}))
