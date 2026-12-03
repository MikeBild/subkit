"""Correlate HTTP and execution receipts with the sanitized Engine log."""
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

engine_log, result_path, output_path, start, finish = sys.argv[1:]
start = datetime.fromisoformat(start)
finish = datetime.fromisoformat(finish)
result = json.loads(Path(result_path).read_text())
events = [
    item for item in map(json.loads, Path(engine_log).read_text().splitlines())
    if start <= datetime.fromisoformat(item['ts']) <= finish
]

unmatched = []
remaining = [event for event in events if event['action'] == 'request.completed']
for receipt in result['observed']['requests']:
    low = datetime.fromisoformat(receipt['started_at']) - timedelta(seconds=1)
    high = datetime.fromisoformat(receipt['finished_at']) + timedelta(seconds=3)
    for index, event in enumerate(remaining):
        if ((event.get('method'), event.get('path'), event.get('status')) ==
                (receipt['method'], receipt['route'], receipt['status'])
                and low <= datetime.fromisoformat(event['ts']) <= high):
            del remaining[index]
            break
    else:
        unmatched.append(receipt)

observed = result['observed']
execution_ids = {row['id'] for row in observed['outcomes']}
if observed.get('timely'):
    execution_ids.add(observed['timely']['id'])
    execution_ids.update(row['id'] for row in observed.get('post_restart', {}).get('executions', []))
if observed.get('interval_exclusion', {}).get('control'):
    interval = observed['interval_exclusion']
    execution_ids.update(row['id'] for row in interval['excluded_runs'])
    execution_ids.add(interval['control']['execution_id'])
if observed.get('interval_validation'):
    trial = observed['interval_validation']
    execution_ids.update([trial['initial_execution_id'], trial['later_execution_id']])
if observed.get('upsert_audit', {}).get('execution'):
    execution_ids.add(observed['upsert_audit']['execution']['id'])
if observed.get('input_edit_cadence', {}).get('control_execution_id'):
    edit = observed['input_edit_cadence']
    execution_ids.update([edit['initial_execution_id'], edit['control_execution_id']])
if observed.get('retry_control'):
    execution_ids.add(observed['retry_control']['execution_id'])
registered = {
    event['execution_id'] for event in events
    if event['action'] == 'execution.queued' and event.get('execution_id')
}
missing_ids = sorted(execution_ids - registered)
verified = not unmatched and not missing_ids and bool(result['observed']['requests'])
Path(output_path).write_text(json.dumps({
    'verified': verified,
    'window': {'started_at': start.isoformat(), 'finished_at': finish.isoformat()},
    'requests_checked': len(result['observed']['requests']),
    'execution_ids': sorted(execution_ids),
    'unmatched_requests': unmatched,
    'missing_scheduler_execution_ids': missing_ids,
}, indent=2) + '\n')
sys.exit(0 if verified else 1)
