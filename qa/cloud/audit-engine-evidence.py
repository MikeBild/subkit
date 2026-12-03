"""Keep only correlation fields from a private fixture engine log."""
import json
import re
import sys

fields = ('ts', 'level', 'module', 'action', 'method', 'path', 'status',
          'execution_id', 'step_id', 'workflow_id', 'trace_id')
path_pattern = re.compile(r'^/[A-Za-z0-9_./:-]+$')
for line in sys.stdin:
    try:
        record = json.loads(line[line.index('{'):])
    except ValueError:
        continue
    if not isinstance(record, dict) or not record.get('ts') or not record.get('action'):
        continue
    out = {key: record[key] for key in fields if isinstance(record.get(key), (str, int))}
    if isinstance(out.get('path'), str):
        out['path'] = out['path'].split('?', 1)[0]  # never keep query values
    if not path_pattern.fullmatch(out.get('path', '')):
        out.pop('path', None)
    print(json.dumps(out, separators=(',', ':')))
