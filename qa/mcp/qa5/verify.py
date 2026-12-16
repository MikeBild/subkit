"""Apply the shared request-log check without turning sibling passes into failures."""
import importlib.util
import json
from pathlib import Path
import sys

spec = importlib.util.spec_from_file_location('verify_log', Path(__file__).parents[2] / 'lib/verify-log.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)
source, output = map(Path, sys.argv[1:])
receipt = json.loads((output / 'attempt.json').read_text())
statuses = [row['status'] for row in receipt['attempts']]
result, events = verifier.check(source.read_text(errors='replace').splitlines(), receipt)
if not any(result[key] for key in ('engine_log_missing', 'engine_log_unexpected', 'engine_log_second_executions')):
    for row, status in zip(result['attempts'], statuses):
        row['status'] = status
(output / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
(output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
