"""Nightly receipts for CLI-only independent upload receivers."""
import importlib.util
import json
from pathlib import Path
import signal
import subprocess
import sys

OWNER = 'cli-correct-invalid-upload-owner-before-transmitting-file'
MIME = 'cli-deliver-export-with-declared-media-type'


def receipt(case, expected, observation):
    status = ('blocked' if observation.get('blocker') else
              'passed' if observation['status'] == 'passed' else 'failed')
    return dict(id=case, status=status, expected=expected,
                actual=json.dumps(observation), observed=observation,
                reason=observation.get('blocker', ''), evidence=[case+'.json'])


def main(binary, output, case):
    script, expected = (
        ('upload-owner-recovery.py', 'Reject malformed owner before transmitting bytes; corrected owner uploads exact bytes and links to the intended owner.')
        if case == OWNER else
        ('streamed-file-delivery.py', 'Store exact export bytes exceeding 5 MiB with application/json in transfer and registration.'))
    spec = importlib.util.spec_from_file_location('receiver', Path(__file__).with_name(script))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    try:
        observed = module.trial(binary) if case == OWNER else module.trial(binary, MIME)
    except (OSError, subprocess.TimeoutExpired) as error:
        observed = dict(status='blocked', blocker=str(error))
    row = receipt(case, expected, observed)
    output = Path(output)
    (output/(case+'.json')).write_text(json.dumps(observed, indent=2)+'\n')
    (output/'spec-results.json').write_text(json.dumps(dict(cases=[row]), indent=2)+'\n')
    return 77 if row['status'] == 'blocked' else 1 if row['status'] == 'failed' else 0


if __name__ == '__main__':
    def interrupted(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupted)
    sys.exit(main(*sys.argv[1:]))
