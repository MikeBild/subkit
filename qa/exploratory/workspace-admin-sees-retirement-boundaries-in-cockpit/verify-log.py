"""Verify this journey's recorded calls and attach its committed decision as evidence."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'lib'))
from attention_log import engine_events, judge, write_result  # noqa: E402

PROOF_PREFIX = "[`AC-2 B-1 "


def main(source, output):
    write_result(source, output, HERE / 'decide.mjs', PROOF_PREFIX)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
