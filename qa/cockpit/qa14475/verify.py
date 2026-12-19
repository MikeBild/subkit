"""QA-14475 Engine-log check: python3 qa/cockpit/qa14475/verify.py <engine log> <results dir>

Reads <results>/attempt.json and writes result.json. Every HTTP call the journey made itself and every
execution it started must appear in the Engine log inside the run window; a missing one makes the run
inconclusive. An execution in the log that the journey did not start fails it (a second run on one
approval). Requests made by the Cockpit browser and the signed CLI are not claimed one by one: they are
counted in engine_log_unclaimed, so the shared check's "unexpected request" rule does not apply here.
"""
import importlib.util
import json
from pathlib import Path
import sys

spec = importlib.util.spec_from_file_location('verify_log', Path(__file__).parents[2] / 'lib/verify-log.py')
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)


def check(lines, receipt):
    statuses = [row['status'] for row in receipt['attempts']]
    result, events = shared.check(lines, receipt)
    unclaimed = result.pop('engine_log_unexpected')
    result['engine_log_unclaimed'] = len(unclaimed)
    # The log decides only between "the journey's own verdicts stand" and a log fault that overrides them.
    log_fault = 'failed' if result['engine_log_second_executions'] else 'inconclusive' if result['engine_log_missing'] else None
    for row, status in zip(result['attempts'], statuses):
        row['status'] = log_fault if log_fault and status == 'passed' else status
    result['status'] = log_fault if log_fault and receipt['verdict_before_log_check'] == 'passed' else receipt['verdict_before_log_check']
    if log_fault == 'failed':
        result['status'] = 'failed'
    return result, events


if __name__ == '__main__':
    source, output = map(Path, sys.argv[1:])
    result, events = check(source.read_text(errors='replace').splitlines(), json.loads((output / 'attempt.json').read_text()))
    (output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
    (output / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({'status': result['status'], 'missing': len(result['engine_log_missing']), 'unclaimed': result['engine_log_unclaimed']}))
